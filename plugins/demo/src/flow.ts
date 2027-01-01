import type { Json } from '@labstead/sdk';
import type { AppSpec } from './homes/types.ts';
import { SECOND } from './time.ts';
import { type DemoLab, openWorld, type World } from './world.ts';

export const pace = (lab: DemoLab) => Math.max(1, Number(lab.settings.speed ?? 1));
export const wait = (lab: DemoLab, seconds: number) => lab.sleep((seconds * SECOND) / pace(lab));

const BEATS = 4;
export async function say(lab: DemoLab, lines: string[], seconds: number): Promise<void> {
  for (let beat = 0; beat < BEATS; beat++) {
    const part = lines.slice((beat * lines.length) / BEATS, ((beat + 1) * lines.length) / BEATS);
    if (part.length > 0) lab.print(part.join('\n'));
    await wait(lab, seconds / BEATS);
  }
}

export async function steps(
  lab: DemoLab,
  list: [text: string, seconds: number, said?: string[]][],
  onStep?: (done: number) => Promise<void>,
): Promise<void> {
  const total = list.reduce((sum, [, seconds]) => sum + seconds, 0);
  let passed = 0;
  for (const [text, seconds, said = []] of list) {
    lab.step(text, Math.round((passed / total) * 100));
    await onStep?.((passed / total) * 100);
    await say(lab, said, seconds);
    passed += seconds;
  }
}

export const note = (lab: DemoLab, world: World, key: string, value: Json) =>
  world.store.set(lab, `event:${key}-${Date.now()}`, value);

export async function restartApp(lab: DemoLab, world: World, spec: AppSpec, seconds = 3): Promise<void> {
  await world.store.remove(lab, `stopped:${spec.id}`);
  await world.store.set(lab, `starting:${spec.id}`, (seconds * SECOND) / pace(lab));
  await note(lab, world, spec.id, { name: `${spec.name} restarted`, type: 'restart', app: spec.id });
  lab.refresh('live');
  await wait(lab, seconds);
  lab.refresh('live');
}

export const reopen = (lab: DemoLab) => () => openWorld(lab);
