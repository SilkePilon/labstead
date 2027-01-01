import { HostError } from '@labstead/sdk';
import type { NasLab } from './options.ts';
import type { Session } from './session.ts';
import type { Job } from './shapes.ts';

const plain = (error: string | null) => (error ?? 'TrueNAS gave no reason').replace(/^\[\w+\] /, '').trim();

export async function follow(lab: NasLab, session: Session, id: number, started?: string): Promise<void> {
  let said = '';
  for (let told = ''; ; ) {
    const [job] = await session.call<Job[]>('core.get_jobs', [['id', '=', id]]);
    if (!job) throw new HostError('missing', 'TrueNAS lost track of this task');
    const { description } = job.progress;
    if (description && description !== said) lab.print((said = description));
    const ended = ['SUCCESS', 'ABORTED', 'FAILED'].includes(job.state);
    if (ended && job.logs_excerpt) lab.print(job.logs_excerpt);
    if (job.state === 'SUCCESS') return;
    if (job.state === 'ABORTED') throw new HostError('stopped', 'The task was stopped in TrueNAS');
    if (job.state === 'FAILED') throw new HostError('service', plain(job.error));
    const text = job.progress.description || started;
    const now = `${text} ${job.progress.percent}`;
    if (text && now !== told) lab.step(text, job.progress.percent ?? undefined);
    told = now;
    await lab.sleep('1s');
  }
}
