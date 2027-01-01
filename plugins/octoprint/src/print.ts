import { type Draft, HostError, HttpError, type Lab, type printer } from '@labstead/sdk';

type PrinterItem = Draft<typeof printer>;
interface Job {
  state: string;
  error?: string | null;
  job?: { file?: { name?: string | null; display?: string | null } };
  progress?: { completion?: number | null; printTimeLeft?: number | null };
}

const ID = 'printer';
const SECOND = 1000;
const DONE = 100;
const states: [RegExp, PrinterItem['state']][] = [
  [/^(printing|starting|sending|pausing|resuming|cancelling|finishing|transferring)/i, 'running'],
  [/^(paused|error|offline after error)/i, 'failed'],
  [/^(operational|ready)/i, 'scheduled'],
];

let name: string | undefined;
async function readName(lab: Lab): Promise<string> {
  name ??= await lab
    .get<{ appearance?: { name?: string } }>('/api/settings')
    .then(({ appearance }) => appearance?.name || 'OctoPrint')
    .catch((error: unknown) => {
      if (error instanceof HostError && error.code === 'denied') return 'OctoPrint';
      throw error;
    });
  return name;
}

const problemOf = ({ state, error }: Job) =>
  /^paused/i.test(state)
    ? 'The print is paused'
    : error || state.replace(/^(offline after )?error:?\s*/i, '') || 'The printer reports an error';

export function printerItem(job: Job, name: string, link: string): PrinterItem {
  const { completion, printTimeLeft } = job.progress ?? {};
  const file = job.job?.file?.display || job.job?.file?.name || undefined;
  const found = states.find(([words]) => words.test(job.state))?.[1] ?? 'offline';
  const isDone = found === 'scheduled' && completion === DONE;
  const isPaused = /^paused/i.test(job.state);
  const isBusy = found === 'running' || isPaused;
  return {
    id: ID,
    name,
    link,
    type: 'threeD',
    state: isDone ? 'succeeded' : found,
    job: isBusy || isDone ? file : undefined,
    progress: isBusy || isDone ? (completion ?? undefined) : undefined,
    timeLeft: isBusy && printTimeLeft ? printTimeLeft * SECOND : undefined,
    problem: found === 'failed' ? problemOf(job) : undefined,
    cannot: [...(found === 'running' ? [] : ['pause']), ...(isPaused ? [] : ['resume']), ...(isBusy ? [] : ['cancel'])],
  };
}

export async function collectPrinter(lab: Lab, link: string): Promise<PrinterItem> {
  const [job, name] = await Promise.all([lab.get<Job>('/api/job'), readName(lab)]);
  return printerItem(job, name, link);
}

const commands = {
  pause: { command: 'pause', action: 'pause' },
  resume: { command: 'pause', action: 'resume' },
  cancel: { command: 'cancel' },
};
export async function control(lab: Lab, command: keyof typeof commands): Promise<void> {
  await lab.post('/api/job', commands[command]).catch((error: unknown) => {
    if (error instanceof HttpError && error.status === 409) throw new Error('The printer is not printing');
    throw error;
  });
  await lab.sleep('1s');
  lab.refresh('printer');
}
