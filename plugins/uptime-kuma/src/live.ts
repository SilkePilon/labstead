import { HostError } from '@labstead/sdk';
import type { KumaLab } from './options.ts';
import { type Reply, type Session, signIn } from './session.ts';
import type { Found } from './shape.ts';
import { Store } from './store.ts';

interface Held {
  session: Session;
  store: Store;
}

const TRIES = 75;
let held: Held | undefined;
let arriving: Promise<unknown> | undefined;

async function enter(lab: KumaLab, onChange: () => void = () => {}): Promise<Held> {
  const store = new Store();
  const session = await signIn(lab, (name, parts) => {
    if (store.take(name, parts)) onChange();
  });
  for (let tries = 0; !store.isComplete && session.open && tries < TRIES; tries++) await lab.sleep('200ms');
  return { session, store };
}

export async function follow(lab: KumaLab): Promise<void> {
  let isReady = false;
  let isPlanned = false;
  const publish = async () => {
    if (!isReady || isPlanned) return;
    isPlanned = true;
    await lab.sleep('1s');
    isPlanned = false;
    if (held) lab.publish({ ...held.store.found(lab) });
  };
  const opening = enter(lab, () => void publish().catch((error: unknown) => lab.log(error)));
  arriving = opening.catch(() => undefined);
  const mine = await opening.finally(() => {
    arriving = undefined;
  });
  held = mine;
  isReady = true;
  try {
    await publish();
    await mine.session.ended;
  } finally {
    if (held === mine) held = undefined;
    mine.session.close();
  }
}

async function use<T>(lab: KumaLab, run: (held: Held) => Promise<T> | T): Promise<T> {
  await arriving;
  if (held?.session.open) return run(held);
  const mine = await enter(lab);
  try {
    return await run(mine);
  } finally {
    mine.session.close();
  }
}

export const collectLive = (lab: KumaLab): Promise<Found> => use(lab, ({ store }) => store.found(lab));
export const readVersion = (lab: KumaLab) => use(lab, ({ store }) => store.version);
export const ask = <T extends Reply>(lab: KumaLab, name: string, ...parts: unknown[]) =>
  use(lab, async ({ session }) => {
    const answer = await session.call<T>(name, ...parts);
    if (!answer.ok) throw new HostError('service', answer.msg ?? 'Uptime Kuma refused');
    return answer;
  });
export const change = async (lab: KumaLab, { id }: { id: string }, name: 'pauseMonitor' | 'resumeMonitor') => {
  await ask(lab, name, Number(id));
  lab.refresh('checks');
};
