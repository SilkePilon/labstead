import { existsSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { Way } from '../../src/host/index.ts';
import { kubeconfigFile, wanted } from './lab.ts';
import { Typing, take, text, useHost } from './setup.ts';

const space = 'labstead-tunnel';
const core = `/api/v1/namespaces/${space}`;
const named = (kind: string, name: string, apiVersion = 'v1') => ({ apiVersion, kind, metadata: { name } });

const app = (name: string, image: string, ports: Record<string, number>, args: string[] = []) => {
  const labels = { app: name };
  const probe = { tcpSocket: { port: Object.values(ports)[0] }, periodSeconds: 1 };
  const open = Object.entries(ports);
  const container = {
    ...{ name, image, args, readinessProbe: probe },
    ports: open.map(([id, containerPort]) => ({ name: id, containerPort })),
  };
  return [
    [
      `/apis/apps/v1/namespaces/${space}/deployments`,
      {
        ...named('Deployment', name, 'apps/v1'),
        spec: {
          selector: { matchLabels: labels },
          template: { metadata: { labels }, spec: { terminationGracePeriodSeconds: 1, containers: [container] } },
        },
      },
    ],
    [
      `${core}/services`,
      {
        ...named('Service', name),
        spec: { selector: labels, ports: open.map(([id, port]) => ({ name: id, port: port + 1, targetPort: id })) },
      },
    ],
  ] as const;
};
const objects = [
  ...app('prometheus', 'quay.io/prometheus/prometheus:v3.9.1', { web: 9090 }),
  ...app('podinfo', 'ghcr.io/stefanprodan/podinfo:6.17.0', { http: 9898 }, []),
  ...app('redis', 'public.ecr.aws/docker/library/redis:8-alpine', { redis: 6379 }),
  [`${core}/serviceaccounts`, named('ServiceAccount', 'reader')],
  [
    `/apis/rbac.authorization.k8s.io/v1/namespaces/${space}/rolebindings`,
    {
      ...named('RoleBinding', 'reader', 'rbac.authorization.k8s.io/v1'),
      roleRef: { apiGroup: 'rbac.authorization.k8s.io', kind: 'ClusterRole', name: 'view' },
      subjects: [{ kind: 'ServiceAccount', name: 'reader', namespace: space }],
    },
  ],
] as const;

describe.runIf(wanted && existsSync(kubeconfigFile()))('Apps in a cluster, seen from outside', () => {
  const kubeconfig = () => readFileSync(kubeconfigFile(), 'utf8');
  const link = () => ({ id: 'cluster', via: 'kubernetes' as const, fields: { kubeconfig: kubeconfig() } });
  const way = (): Way => ({ link: link(), name: 'Lab', home: false });
  const reach = (address: string, ways: Way[] = [way()], more: object = {}) =>
    useHost({ link: { address, typed: true, ...more }, ways: () => ways });
  const podsOf = async (get: (path: string, options?: object) => Promise<any>, name: string) =>
    (await get(`${core}/pods?labelSelector=app%3D${name}`)).items.filter(
      ({ metadata }: any) => !metadata.deletionTimestamp,
    );

  beforeAll(async () => {
    const { get } = useHost({ link: link() });
    await get('/api/v1/namespaces', { json: named('Namespace', space), ok: [409] });
    for (const [path, json] of objects) await get(path, { json, ok: [409] });
    const until = Date.now() + 110_000;
    for (;;) {
      const pods = (await get(`${core}/pods`)).items;
      const ready = pods.filter(({ status }: any) =>
        status.conditions?.some(({ type, status }: any) => type === 'Ready' && status === 'True'),
      );
      if (ready.length >= 3) return;
      if (Date.now() > until) throw new Error('The apps of this test do not start');
      await new Promise((go) => setTimeout(go, 1000));
    }
  }, 120_000);
  afterAll(async () => {
    if (process.env.LABSTEAD_KEEP) return;
    await useHost({ link: link() }).get(`/api/v1/namespaces/${space}`, { method: 'DELETE' });
  });

  test('reads Prometheus by every name a service has', async () => {
    const started = performance.now();
    for (const end of ['', '.svc', '.svc.cluster.local']) {
      const { get } = reach(`http://prometheus.${space}${end}:9091`);
      expect((await get('/api/v1/status/buildinfo')).data.version).toBe('3.9.1');
    }
    console.info('three names', Math.round(performance.now() - started), 'ms');
  }, 30_000);

  test('reads it by the address of the service and of the pod', async () => {
    const { get } = useHost({ link: link() });
    const { spec } = await get(`${core}/services/prometheus`);
    const [pod] = await podsOf(get, 'prometheus');
    const places = [`${spec.clusterIP}:9091`, `${pod.status.podIP}:9090`];
    for (const place of places) {
      const one = reach(`http://${place}`);
      const answer = await one.get('/api/v1/status/buildinfo');
      expect(answer.data.version).toBe('3.9.1');
    }
  }, 30_000);

  test('answers 200 requests at the same time', async () => {
    const { get } = reach(`http://prometheus.${space}.svc:9091`);
    const started = performance.now();
    const all = await Promise.all(Array.from({ length: 200 }, (_, n) => get(`/api/v1/query?query=vector(${n})`)));
    console.info('200 requests', Math.round(performance.now() - started), 'ms');
    expect(all.map(({ data }) => Number(data.result[0].value[1]))).toEqual(Array.from({ length: 200 }, (_, n) => n));
  }, 60_000);

  test('goes on when the pod is replaced during a request', async () => {
    const admin = useHost({ link: link() });
    const { get } = reach(`http://podinfo.${space}.svc:9899`);
    const before = (await get('/')).hostname;
    const slow = get('/delay/3');
    await new Promise((go) => setTimeout(go, 500));
    await admin.get(`${core}/pods/${before}?gracePeriodSeconds=0`, { method: 'DELETE' });
    const started = performance.now();
    const answer = await slow;
    console.info('replaced', Math.round(performance.now() - started), 'ms');
    expect(answer.delay).toBe(3);
    expect((await get('/')).hostname).not.toBe(before);
  }, 60_000);

  test('opens a WebSocket', async () => {
    const { call } = reach(`http://podinfo.${space}.svc:9899`);
    const typing = new Typing();
    const output = await call('http.socket', ['/ws/echo', {}, typing]);
    typing.type('hello from outside');
    const [first] = await take<Uint8Array | string>(output, 1);
    expect(Buffer.from(first!).toString()).toContain('hello from outside');
  }, 30_000);

  test('speaks with Redis', async () => {
    const { call } = reach(`redis.${space}.svc:6380`);
    const typing = new Typing();
    const output = await call('tcp', [`redis.${space}.svc:6380`, {}, typing]);
    const large = 'x'.repeat(300_000);
    const set = `*3\r\n$3\r\nSET\r\n$3\r\nbig\r\n$${large.length}\r\n${large}\r\n`;
    typing.type(set, 'STRLEN big\r\nGET big\r\nPING\r\n');
    let seen = '';
    for await (const chunk of output as AsyncIterable<Uint8Array>) {
      seen += text([chunk]);
      if (seen.endsWith('+PONG\r\n')) break;
    }
    expect(seen).toBe(`+OK\r\n:300000\r\n$300000\r\n${large}\r\n+PONG\r\n`);
  }, 30_000);

  test('says what to do when the account may not forward', async () => {
    const { get } = useHost({ link: link() });
    const made = await get(`${core}/serviceaccounts/reader/token`, {
      json: { ...named('TokenRequest', 'reader', 'authentication.k8s.io/v1'), spec: {} },
    });
    const { readKubeconfig } = await import('../../src/host/kubernetes/kubeconfig.ts');
    const address = (await readKubeconfig(kubeconfig())).url.href;
    const limited: Way = {
      ...{ name: 'Lab', home: false },
      link: { id: 'limited', via: 'kubernetes', address, fields: { token: made.status.token } },
    };
    for (const end of ['.svc', '.svc.cluster.local'])
      await expect(reach(`http://prometheus.${space}${end}:9091`, [limited]).get('/-/ready')).rejects.toMatchObject({
        code: 'name',
        message: expect.stringMatching(/^This address only works inside the cluster: allow port-forward/),
      });
  }, 40_000);

  test('names what is wrong', async () => {
    await expect(reach(`http://nothing.${space}.svc`).get('/')).rejects.toThrow(/There is no service nothing/);
    await expect(reach(`http://podinfo.${space}.svc:1`).get('/')).rejects.toThrow(/has no port 1/);
  }, 40_000);
});
