import type { Driver, Package, Progress, ReadLine } from './driver.ts';
import { readJob, type Watching } from './follow.ts';
import type { Output } from './output.ts';
import { quote, type Reach, runScript, streamScript } from './reach.ts';
import follow from './script/follow.sh';
import job from './script/job.sh';
import jobLib from './script/job-lib.sh';
import lib from './script/lib.sh';
import ready from './script/ready.sh';
import start from './script/start.sh';

export interface Ready {
  space: Record<string, number>;
  battery?: { charge: number; status: string };
  job?: string;
  denied: boolean;
  boot: string;
}

export function readReady(text: string): Ready {
  const found: Ready = { space: {}, denied: false, boot: '' };
  for (const line of text.split('\n')) {
    const [word = '', ...rest] = line.trim().split(/\s+/);
    if (word === 'space') found.space[rest[0]!] = Number(rest[4]) * 1024;
    else if (word === 'battery') found.battery = { charge: Number(rest[0]), status: rest[1] ?? '' };
    else if (word === 'job') found.job = rest[0];
    else if (word === 'denied') found.denied = true;
    else if (word === 'boot') found.boot = rest[0] ?? '';
  }
  return found;
}

export async function look(lab: Reach, id: string, driver?: Driver): Promise<Ready> {
  const command = driver?.command?.replaceAll('$goal', 'upgrade --with-new-pkgs').replaceAll('$verb', 'update') ?? '';
  const { out } = await runScript(lab, id, `${lib}\n${jobLib}\ncommand=${quote(command)}\n${ready}`, {
    timeout: '40s',
  });
  return readReady(out);
}

export interface Work {
  body: string;
  driver: Driver;
  only?: Package[];
}

const jobText = (id: string, { body, driver, only }: Work) => `${lib}
${jobLib}
here=$folder/${id}
locks=${quote((driver.locks ?? []).join(' '))} names=${quote((driver.busy ?? []).join(' '))} reboots=${/ostree|bootc|transactional|freebsd-update|eeprom/.test(driver.id) ? 1 : "''"}
only=${quote((only ?? []).map(({ name }) => name).join(' '))}
install() {
${body}
}
${job}`;

export async function startJob(lab: Reach, machine: string, id: string, work: Work): Promise<string> {
  const text = `${lib}\n${jobLib}\nid=${id}\njob=${quote(jobText(id, work))}\n${start}`;
  const { out, err } = await runScript(lab, machine, text, { timeout: '40s' });
  const [, word, other] = /^@(started|running|full)(?: (\S+))?$/m.exec(out) ?? [];
  if (word === 'started' || word === 'running') return other!;
  if (word === 'full' || /No space left/.test(err)) throw new Error('The disk is full');
  throw new Error(err.trim().split('\n').at(-1) || 'The installation did not start');
}

export async function watchJob(
  lab: Reach,
  machine: string,
  id: string,
  readLine: ReadLine | undefined,
  watching: Watching,
  tell: (progress: Progress) => void,
  output?: Output,
): Promise<boolean> {
  const script = `${lib}\n${jobLib}\nid=${quote(id)} from=${watching.seen}\n${follow}`;
  return readJob(streamScript(lab, machine, script), readLine, watching, tell, output);
}
