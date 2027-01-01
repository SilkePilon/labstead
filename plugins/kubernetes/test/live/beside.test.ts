import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Raw } from '../../src/api/objects.ts';
import { labConfig, type OpenCluster, openCluster } from './cluster.ts';
import { kubectl } from './forge.ts';

const config = process.env.LABSTEAD_TEST_LAB!;
const space = `labstead-beside-${Date.now() % 100_000}`;
const image = (version: number) => `public.ecr.aws/docker/library/postgres:${version}-alpine`;
const manifest = `apiVersion: v1
kind: Namespace
metadata: { name: ${space} }
---
apiVersion: v1
kind: Secret
metadata: { name: db, namespace: ${space} }
stringData: { password: made-up }
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata: { name: data, namespace: ${space} }
spec: { accessModes: [ReadWriteOnce], resources: { requests: { storage: 1Gi } } }
---
apiVersion: v1
kind: Service
metadata: { name: db, namespace: ${space} }
spec: { selector: { app: db }, ports: [{ port: 5432 }] }
---
apiVersion: apps/v1
kind: Deployment
metadata: { name: db, namespace: ${space} }
spec:
  strategy: { type: Recreate }
  selector: { matchLabels: { app: db } }
  template:
    metadata: { labels: { app: db } }
    spec:
      securityContext: { fsGroup: 70 }
      containers:
        - name: db
          image: ${image(17)}
          env:
            - { name: PGDATA, value: /data/17 }
            - { name: POSTGRES_PASSWORD, valueFrom: { secretKeyRef: { name: db, key: password } } }
          readinessProbe: { exec: { command: [pg_isready, -U, postgres, -h, 127.0.0.1] }, periodSeconds: 2 }
          resources: { limits: { memory: 256Mi } }
          volumeMounts: [{ name: data, mountPath: /data }]
      volumes: [{ name: data, persistentVolumeClaim: { claimName: data } }]
`;

let cluster: OpenCluster;
beforeAll(async () => {
  if (!labConfig) return;
  await kubectl(config, ['apply', '-f', '-'], manifest);
  await kubectl(config, ['rollout', 'status', '-n', space, 'deployment/db', '--timeout=80s']);
  cluster = await openCluster({ config: labConfig });
  cluster.watch();
  await cluster.collect('usage');
}, 90_000);
afterAll(async () => {
  if (!labConfig) return;
  await cluster.close();
  await kubectl(config, ['delete', 'namespace', space, '--wait=false']);
});

test.skipIf(!labConfig)('runs a newer database beside the old one', { timeout: 100_000 }, async () => {
  const item = cluster.stage.all('part').find(({ app }) => app === `${space}/db`)!;
  const named = { item, name: 'new database' };
  const run = async (command: string, options: object = {}) => {
    const result = { code: -1, out: '', err: '' };
    for await (const chunk of await cluster.call<AsyncIterable<Partial<typeof result>>>('beside.run', {
      ...named,
      command,
      options,
    })) {
      result.out += chunk.out ?? '';
      result.err += chunk.err ?? '';
      result.code = chunk.code ?? result.code;
    }
    return result;
  };
  await cluster.call('beside.start', { ...named, image: image(17) }, 90_000);
  const { host } = await cluster.call<{ host: string }>('beside.start', { ...named, image: image(18) }, 90_000);

  const pods = JSON.parse(await kubectl(config, ['get', 'pods', '-n', space, '-o', 'json'])).items;
  const helpers = pods.filter((pod: Raw) => pod.metadata.labels['app.kubernetes.io/component'] === 'beside');
  expect(helpers).toHaveLength(1);
  const part = pods.find((pod: Raw) => pod.metadata.labels.app === 'db');
  expect(helpers[0].spec.nodeName).toBe(part.spec.nodeName);
  expect(helpers[0].metadata.ownerReferences).toMatchObject([{ kind: 'Deployment', name: 'db' }]);
  expect(helpers[0].spec).toMatchObject({
    activeDeadlineSeconds: 43_200,
    containers: [{ resources: { limits: { memory: '256Mi' } } }],
  });
  const { items } = await cluster.collect('usage');
  expect(items.app!.filter((app) => String(app.id).startsWith(`${space}/`))).toMatchObject([
    { id: `${space}/db`, state: 'running', replicas: 1, ready: 1 },
  ]);
  expect(items.part!.filter((one) => one.app === `${space}/db`)).toHaveLength(1);

  const sql = 'create table notes(id int); insert into notes select generate_series(1, 5000);';
  const login = `PGPASSWORD="$POSTGRES_PASSWORD" psql -v ON_ERROR_STOP=1 -h ${host} -U postgres -tA`;
  expect(await run(login, { input: sql })).toMatchObject({ code: 0, err: '' });
  const seen = await run(
    `pg_dump --version; ${login} -c 'select count(*) from notes'; cat /data/17/PG_VERSION; echo $COLOR; exit 3`,
    { env: { COLOR: 'light blue' } },
  );
  expect(seen).toMatchObject({
    code: 3,
    out: expect.stringMatching(/PostgreSQL\) 18\.[\s\S]*\n5000\n17\nlight blue\n$/),
  });

  await cluster.stage.act('stop', `${space}/db`);
  expect(await run('cat /data/17/PG_VERSION')).toMatchObject({ code: 0, out: '17\n' });
  await cluster.call('beside.stop', named);
  await cluster.call('beside.stop', named);
  await expect(run('true')).rejects.toMatchObject({ code: 'missing' });
});

test.skipIf(!labConfig)('says why it cannot start', { timeout: 100_000 }, async () => {
  const item = cluster.stage.all('part').find(({ app }) => app === 'data/postgres')!;
  await expect(
    cluster.call('beside.start', { item: { ...item, id: 'nowhere/none', from: [] }, name: 'x', image: image(18) }),
  ).rejects.toMatchObject({ code: 'missing' });
});
