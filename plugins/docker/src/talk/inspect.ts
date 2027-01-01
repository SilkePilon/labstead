import type { Inside } from '@labstead/sdk';
import { findTarget, type Held, inspectNow } from '../act/find.ts';
import { readEnv } from '../apps/unit.ts';
import type { AnyLab } from '../engine/types.ts';

export async function readInside(lab: AnyLab, { item }: { item: Held }): Promise<Inside> {
  const { main } = await findTarget(lab, item);
  const details = await inspectNow(lab, main.seen.Id);
  return { labels: main.labels, variables: readEnv(details?.Config.Env) };
}
