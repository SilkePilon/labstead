import { followEvents } from './collect/events.ts';
import { isDesktop, readInfo } from './collect/machine.ts';
import { readRights, refused } from './engine/rights.ts';
import type { AnyLab } from './engine/types.ts';
import { learnFacts } from './host/facts.ts';

async function keepGoing(lab: AnyLab, run: () => Promise<void>): Promise<void> {
  for (let pause = 5; ; pause = Math.min(pause * 2, 300)) {
    const startedAt = Date.now();
    try {
      await run();
      return;
    } catch (error) {
      lab.signal.throwIfAborted();
      lab.log(error instanceof Error ? error.message : error);
    }
    if (Date.now() - startedAt > 60_000) pause = 5;
    await lab.sleep(pause * 1000);
  }
}

export async function watch(lab: AnyLab): Promise<void> {
  const rights = await readRights(lab);
  const canHelp = rights.info && !refused(rights).includes('run');
  const learn = async () => {
    const info = await readInfo(lab);
    for (; !isDesktop(info); await lab.sleep('12h')) await learnFacts(lab, info);
  };
  await Promise.all([
    rights.events ? keepGoing(lab, () => followEvents(lab)) : undefined,
    canHelp ? keepGoing(lab, learn) : undefined,
  ]);
}
