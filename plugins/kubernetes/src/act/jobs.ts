import { HostError } from '@labstead/sdk';
import { type AnyLab, change, clear, find, listAll, read } from '../api/client.ts';
import { conditionOf } from '../api/objects.ts';
import { pathOf, resources } from '../api/resources.ts';
import { theCluster } from '../live/cluster.ts';
import { slimPod } from '../live/slim.ts';
import { problemOf } from '../read/words.ts';
import { localId, type Target } from '../target.ts';

const splitId = (lab: AnyLab, item: Target) => {
  const [space = '', ...rest] = localId(lab, item).split('/');
  return rest[0] === 'job' ? { space, name: rest[1]!, loose: true } : { space, name: rest[0]!, loose: false };
};

const shorten = (name: string) => `${name.slice(0, 52)}-${crypto.randomUUID().slice(0, 5)}`;

export async function waitJob(lab: AnyLab, space: string, name: string, limit: number): Promise<void> {
  const startedAt = Date.now();
  for (;;) {
    const job = await find(lab, resources.jobs, space, name);
    if (!job) throw new HostError('stopped', 'The job was removed');
    if (conditionOf(job, 'Complete')?.status === 'True') return;
    const now = Date.now();
    if (conditionOf(job, 'Failed')?.status === 'True') {
      const pods = await listAll(lab, resources.pods, { space, labels: `batch.kubernetes.io/job-name=${name}` });
      const problem = pods.map((pod) => problemOf(slimPod(pod), now)).find(Boolean);
      throw new HostError('service', problem ?? conditionOf(job, 'Failed')?.message ?? 'The job failed');
    }
    if (now - startedAt > limit) throw new HostError('timeout', 'The job still runs');
    await lab.sleep(1500);
  }
}

export async function runJob(lab: AnyLab, item: Target): Promise<void> {
  const { space, name } = splitId(lab, item);
  const cron = await read(lab, resources.cronJobs, space, name);
  const { metadata = {}, spec } = cron.spec.jobTemplate;
  const made = await clear(
    lab.post(pathOf(resources.jobs, space), {
      apiVersion: 'batch/v1',
      kind: 'Job',
      metadata: {
        name: shorten(name),
        namespace: space,
        labels: metadata.labels,
        annotations: { ...metadata.annotations, 'cronjob.kubernetes.io/instantiate': 'manual' },
        ownerReferences: [{ apiVersion: 'batch/v1', kind: 'CronJob', name, uid: cron.metadata.uid, controller: true }],
      },
      spec,
    }),
  );
  await waitJob(lab, space, made.metadata.name, 3_500_000);
}

export async function stopJob(lab: AnyLab, item: Target): Promise<void> {
  const { space, name, loose } = splitId(lab, item);
  const cluster = theCluster();
  await cluster.ready(lab);
  const running = cluster.reflectors.jobs.all.filter(
    (job) =>
      job.space === space &&
      !job.result &&
      (loose ? job.name === name : job.owner?.kind === 'CronJob' && job.owner.name === name),
  );
  if (running.length === 0) throw new HostError('input', `${item.name} does not run`);
  for (const job of running)
    await clear(lab.delete(pathOf(resources.jobs, space, job.name), { query: { propagationPolicy: 'Background' } }));
}

export async function suspendJob(lab: AnyLab, item: Target, suspend: boolean): Promise<void> {
  const { space, name } = splitId(lab, item);
  await change(lab, pathOf(resources.cronJobs, space, name), { spec: { suspend } });
}
