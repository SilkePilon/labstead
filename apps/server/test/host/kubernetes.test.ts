import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { readKubeconfig } from '../../src/host/kubernetes/kubeconfig.ts';
import { kubeconfigFile, wanted } from './lab.ts';
import { Typing, take, text, useHost } from './setup.ts';

const podWith = (image: string, nodeName: string) => ({
  apiVersion: 'v1',
  kind: 'Pod',
  metadata: { name: 'labstead-host-echo', namespace: 'default' },
  spec: {
    nodeName,
    terminationGracePeriodSeconds: 0,
    containers: [
      {
        name: 'main',
        image,
        imagePullPolicy: 'Never',
        command: ['sh', '-c', 'while true; do nc -l -p 8080 -e echo hi; sleep 1; done'],
      },
    ],
  },
});
interface Node {
  metadata: { name: string };
  status: { images: { names: string[] }[] };
}

function pickImage(nodes: Node[]): [image: string, node: string] {
  for (const { metadata, status } of nodes) {
    const names = status.images.flatMap(({ names }) => names);
    const image = names.find((name) => /alpine|busybox/.test(name));
    if (image) return [image, metadata.name];
  }
  throw new Error('No node has an alpine or busybox image');
}

describe.runIf(wanted && existsSync(kubeconfigFile()))('Kubernetes', () => {
  const fields = () => ({ kubeconfig: readFileSync(kubeconfigFile(), 'utf8') });

  const server = async () => (await readKubeconfig(fields().kubeconfig)).url.href;

  test('answers with a kubeconfig and with a token', async () => {
    const { get } = useHost({ link: { via: 'kubernetes', fields: fields() } });
    expect((await get('/api/v1/nodes')).items.length).toBeGreaterThan(0);
    await expect(get('/api/v1/nodes/nothing')).rejects.toMatchObject({
      status: 404,
      message: expect.stringContaining('nodes "nothing" not found'),
    });
    const address = await server();
    const made = await get('/api/v1/namespaces/default/serviceaccounts/default/token', {
      json: { apiVersion: 'authentication.k8s.io/v1', kind: 'TokenRequest', spec: {} },
    });
    const token = useHost({ link: { via: 'kubernetes', address, fields: { token: made.status.token } } });
    expect((await token.get('/api')).kind).toBe('APIVersions');
    await expect(token.get('/api/v1/namespaces')).rejects.toMatchObject({ status: 403, code: 'denied' });
    const wrong = useHost({ link: { via: 'kubernetes', address, fields: { token: 'wrong' } } });
    await expect(wrong.get('/api/v1/namespaces')).rejects.toMatchObject({ code: 'login' });
  });

  test('watches, patches, runs a command and forwards a port in a pod', async () => {
    const { get, call } = useHost({ link: { via: 'kubernetes', fields: fields() } });
    const pod = podWith(...pickImage((await get('/api/v1/nodes')).items));
    const path = '/api/v1/namespaces/default/pods';
    const one = `${path}/${pod.metadata.name}`;
    await get(`${one}?gracePeriodSeconds=0`, { method: 'DELETE', ok: [404] });
    const { body: watch } = (await call('http.fetch', [
      `${path}?watch=1&fieldSelector=metadata.name=${pod.metadata.name}`,
      { timeout: '30s' },
    ])) as { body: AsyncIterable<Uint8Array> };
    await get(path, { json: pod });
    try {
      let seen = '';
      for await (const chunk of watch) {
        seen += Buffer.from(chunk);
        if (seen.includes('"ready":true')) break;
      }
      const patched = await get(one, {
        method: 'PATCH',
        json: { metadata: { labels: { a: 'b' } } },
        headers: { 'content-type': 'application/merge-patch+json' },
      });
      expect(patched.metadata.labels).toEqual({ a: 'b' });

      const typing = new Typing();
      const command = ['sh', '-c', 'read a; echo got-$a; echo bad >&2; exit 3']
        .map((part) => `command=${encodeURIComponent(part)}`)
        .join('&');
      const output = await call('http.socket', [
        `${one}/exec?stdin=1&stdout=1&stderr=1&${command}`,
        { protocols: ['v5.channel.k8s.io'] },
        typing,
      ]);
      typing.type(Buffer.from('\0hello\n'));
      const parts = (await take<Uint8Array>(output)).map((part) => Buffer.from(part));
      const channel = (number: number) =>
        text(parts.filter((part) => part[0] === number).map((part) => part.subarray(1)));
      expect(channel(1)).toBe('got-hello\n');
      expect(channel(2)).toBe('bad\n');
      expect(JSON.parse(channel(3))).toMatchObject({ status: 'Failure', details: { causes: [{ message: '3' }] } });

      const forwarded = await call('http.socket', [
        `${one}/portforward?ports=8080`,
        { protocols: ['v4.channel.k8s.io'] },
        new Typing(),
      ]);
      const messages = (await take<Uint8Array>(forwarded, 3)).map((part) => Buffer.from(part));
      expect(text(messages.filter((part) => part[0] === 0).map((part) => part.subarray(1)))).toContain('hi\n');
    } finally {
      await get(`${one}?gracePeriodSeconds=0`, { method: 'DELETE' });
    }
  }, 40_000);
});
