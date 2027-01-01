import type { AnyLab, Info } from '../engine/types.ts';
import script from './facts.sh';
import { type Facts, readFacts } from './facts-text.ts';
import { askHelper } from './helper.ts';
import { imageWithShell } from './images.ts';

export type { Facts } from './facts-text.ts';

const DAY = 86_400_000;

interface Kept {
  at: number;
  engine: string;
  facts: Facts;
}

let kept: Kept | undefined;
export const lastFacts = () => kept?.facts;

export async function learnFacts(lab: AnyLab, info: Info): Promise<void> {
  const engine = info.ID ?? info.Name;
  kept ??= await lab.keep.get<Kept>('facts');
  if (kept?.engine !== engine) kept = undefined;
  if (kept && Date.now() - kept.at < DAY) return;
  const { code, out, err } = await askHelper(lab, {
    use: 'facts',
    image: await imageWithShell(lab),
    entrypoint: ['sh', '-c'],
    cmd: [script],
    minutes: 5,
    host: {
      NetworkMode: 'host',
      UsernsMode: 'host',
      ReadonlyRootfs: true,
      CapDrop: ['ALL'],
      CapAdd: ['DAC_READ_SEARCH'],
      Binds: ['/:/host:ro'],
    },
  });
  if (code !== 0 && out === '') throw new Error(`The facts of the machine cannot be read: ${err.trim()}`);
  kept = { at: Date.now(), engine, facts: readFacts(out.split('\n').filter(Boolean)) };
  await lab.keep.set('facts', kept);
  lab.refresh('containers');
}
