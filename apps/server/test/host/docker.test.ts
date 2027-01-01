import { describe, expect, test } from 'vitest';
import { lab, wanted } from './lab.ts';
import { Typing, take, text, useHost } from './setup.ts';

const name = 'labstead-host-exec';

describe.runIf(wanted)('Docker', () => {
  test.each(['socket', 'tcp'] as const)('answers over %s', async (way) => {
    const { get, call } = useHost({ link: { via: 'docker', address: lab.docker.api[way] } });
    expect(await get('/version')).toMatchObject({ ApiVersion: expect.any(String) });
    const containers = await get('/containers/json', { query: { all: true, limit: 3 } });
    expect(containers.length).toBeGreaterThan(0);
    const { body } = (await call('http.fetch', [
      `/containers/${containers[0].Id}/logs?stdout=1&stderr=1&tail=2`,
      {},
    ])) as { body: unknown };
    expect(body).toBeDefined();
    await expect(get('/containers/nothing-here/json')).rejects.toMatchObject({
      status: 404,
      code: 'missing',
      message: expect.stringContaining('No such container: nothing-here'),
    });
  });

  test('reads events while they happen and types into exec', async () => {
    const { get, call } = useHost({ link: { via: 'docker', address: lab.docker.api.socket } });
    const images: { RepoTags: string[] | null }[] = await get('/images/json');
    const image = images.flatMap(({ RepoTags }) => RepoTags ?? []).find((tag) => /caddy|traefik|alpine/.test(tag))!;
    await get(`/containers/${name}`, { method: 'DELETE', query: { force: true }, ok: [404] });
    const { body: events } = (await call('http.fetch', [
      '/events',
      { query: { filters: JSON.stringify({ container: [name] }) } },
    ])) as { body: unknown };
    const seen = take<Uint8Array>(events, 1);
    const { Id } = await get(`/containers/create?name=${name}`, {
      json: { Image: image, Entrypoint: ['sleep', '300'], Cmd: [] },
    });
    try {
      expect(text(await seen)).toContain('"Action":"create"');
      await get(`/containers/${Id}/start`, { method: 'POST' });
      const exec = await get(`/containers/${Id}/exec`, {
        json: {
          AttachStdin: true,
          AttachStdout: true,
          AttachStderr: true,
          Cmd: ['sh', '-c', 'read a; echo got-$a; wc -c; echo end'],
        },
      });
      const typing = new Typing();
      const output = await call('http.upgrade', [
        `/exec/${exec.Id}/start`,
        { method: 'POST', json: { Detach: false, Tty: false } },
        typing,
      ]);
      typing.type('hello\n', new Uint8Array(100_000));
      typing.end();
      const raw = text(await take(output));
      expect(raw).toContain('got-hello');
      expect(raw).toContain('100000');
      expect(raw).toContain('end');
    } finally {
      await get(`/containers/${Id}?force=true`, { method: 'DELETE' });
    }
  });
});
