import { HostError } from '@labstead/sdk';
import { mergeThing, removeThing } from '../api/any.ts';
import { type AnyLab, clear, listAll } from '../api/client.ts';
import { conditionOf, type Raw, type Thing } from '../api/objects.ts';
import { pathOf, resources } from '../api/resources.ts';
import type { Release } from '../read/groups.ts';
import { PodOutput } from './telling.ts';

const IMAGE = 'cgr.dev/chainguard/helm:latest';
const LIMIT = 900_000;
const ACCOUNT = 'labstead-helm';

async function identity(lab: AnyLab): Promise<{ space: string; account: string; made: Thing[] }> {
  const answer = await lab
    .post('/apis/authentication.k8s.io/v1/selfsubjectreviews', {
      apiVersion: 'authentication.k8s.io/v1',
      kind: 'SelfSubjectReview',
    })
    .catch(() => undefined);
  const [, space, account] =
    /^system:serviceaccount:([^:]+):(.+)$/.exec(answer?.status?.userInfo?.username ?? '') ?? [];
  if (space && account) return { space, account, made: [] };
  const made: Thing[] = [
    { apiVersion: 'v1', kind: 'ServiceAccount', metadata: { name: ACCOUNT, namespace: 'kube-system', uid: '' } },
    {
      apiVersion: 'rbac.authorization.k8s.io/v1',
      kind: 'ClusterRoleBinding',
      metadata: { name: ACCOUNT, uid: '' },
      roleRef: { apiGroup: 'rbac.authorization.k8s.io', kind: 'ClusterRole', name: 'cluster-admin' },
      subjects: [{ kind: 'ServiceAccount', name: ACCOUNT, namespace: 'kube-system' }],
    },
  ].map(withoutUid);
  for (const thing of made) await mergeThing(lab, thing);
  return { space: 'kube-system', account: ACCOUNT, made };
}

const withoutUid = (thing: Thing): Thing => {
  const { uid: _uid, ...metadata } = thing.metadata;
  return { ...thing, metadata: metadata as Thing['metadata'] };
};

async function podOf(lab: AnyLab, space: string, job: string): Promise<string | undefined> {
  const [pod] = await listAll(lab, resources.pods, { space, labels: `batch.kubernetes.io/job-name=${job}` });
  return pod?.metadata.name;
}

export async function runHelm(lab: AnyLab, args: string[], values?: string): Promise<void> {
  const { space, account, made } = await identity(lab);
  const name = `labstead-helm-${crypto.randomUUID().slice(0, 8)}`;
  const volumes: Raw[] = [
    { name: 'home', emptyDir: {} },
    ...(values === undefined ? [] : [{ name: 'values', secret: { secretName: name } }]),
  ];
  try {
    if (values !== undefined) {
      await clear(
        lab.post(pathOf(resources.secrets, space), {
          apiVersion: 'v1',
          kind: 'Secret',
          metadata: { name, namespace: space },
          stringData: { 'values.yaml': values },
        }),
      );
    }
    await clear(
      lab.post(pathOf(resources.jobs, space), {
        apiVersion: 'batch/v1',
        kind: 'Job',
        metadata: {
          name,
          namespace: space,
          labels: { 'app.kubernetes.io/name': 'labstead', 'app.kubernetes.io/component': 'helm' },
        },
        spec: {
          backoffLimit: 0,
          ttlSecondsAfterFinished: 600,
          activeDeadlineSeconds: LIMIT / 1000,
          template: {
            metadata: { labels: { 'app.kubernetes.io/name': 'labstead', 'app.kubernetes.io/component': 'helm' } },
            spec: {
              restartPolicy: 'Never',
              serviceAccountName: account,
              containers: [
                {
                  name: 'helm',
                  image: IMAGE,
                  args,
                  env: [
                    { name: 'HOME', value: '/home/helm' },
                    { name: 'HELM_CACHE_HOME', value: '/home/helm/cache' },
                    { name: 'HELM_CONFIG_HOME', value: '/home/helm/config' },
                  ],
                  volumeMounts: [
                    { name: 'home', mountPath: '/home/helm' },
                    ...(values === undefined ? [] : [{ name: 'values', mountPath: '/values', readOnly: true }]),
                  ],
                  resources: { requests: { cpu: '50m', memory: '64Mi' } },
                },
              ],
              volumes,
            },
          },
        },
      }),
    );
    lab.step('Helm is running…');
    await waitHelm(lab, space, name);
  } finally {
    await lab
      .delete(pathOf(resources.jobs, space, name), { query: { propagationPolicy: 'Background' } })
      .catch(() => {});
    if (values !== undefined) await lab.delete(pathOf(resources.secrets, space, name)).catch(() => {});
    for (const thing of made) await removeThing(lab, thing).catch(() => {});
  }
}

async function waitHelm(lab: AnyLab, space: string, name: string): Promise<void> {
  const startedAt = Date.now();
  const told = new PodOutput(lab);
  let pod: string | undefined;
  while (Date.now() - startedAt < LIMIT) {
    const job = await lab.get<Thing>(pathOf(resources.jobs, space, name));
    const [complete, failed] = ['Complete', 'Failed'].map((type) => conditionOf(job, type)?.status === 'True');
    pod ??= await podOf(lab, space, name).catch(() => undefined);
    await told.read(space, pod, complete || failed);
    if (complete) return;
    if (failed) {
      const output = told.text.trim();
      const error = output.split('\n').findLast((line) => /error/i.test(line)) ?? output.split('\n').at(-1);
      throw new HostError('service', error ? `Helm: ${error.replace(/^Error:\s*/i, '')}` : 'Helm failed');
    }
    await lab.sleep(2000);
  }
  throw new HostError('timeout', 'Helm did not finish');
}

export interface ChartFile {
  chart: string;
  repository: string;
  version: string;
  values?: Raw;
}
export async function upgradeRelease(lab: AnyLab, { space, name }: Release, file: ChartFile): Promise<void> {
  const oci = file.repository.startsWith('oci://');
  const chart = oci ? [`${file.repository}/${file.chart}`] : [file.chart, '--repo', file.repository];
  const values = await lab.yaml.write(file.values ?? {});
  await runHelm(
    lab,
    [
      'upgrade',
      '--install',
      name,
      ...chart,
      '--version',
      String(file.version),
      '--namespace',
      space,
      '--values',
      '/values/values.yaml',
      '--reset-values',
      '--wait',
      '--timeout',
      '10m',
    ],
    values,
  );
}

export const removeRelease = (lab: AnyLab, { space, name }: Release): Promise<void> =>
  runHelm(lab, ['uninstall', name, '--namespace', space, '--wait', '--timeout', '5m']);
