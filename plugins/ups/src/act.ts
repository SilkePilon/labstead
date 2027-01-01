import { HostError, type Item, type ups } from '@labstead/sdk';
import { readNut, runNut } from './nut.ts';
import type { UpsLab } from './options.ts';
import { findServer } from './server.ts';

export async function command(
  lab: UpsLab,
  item: Item<typeof ups>,
  which: 'testCommand' | 'muteCommand',
): Promise<void> {
  const { type, place } = await findServer(lab);
  if (type !== 'nut') throw new HostError('denied', 'The apcupsd server has no commands');
  const name = (await readNut(lab, place)).find(({ id }) => id === item.id)?.[which];
  if (!name) throw new HostError('input', 'This UPS does not support that command');
  await runNut(lab, place, item.id, name);
  lab.refresh('status');
}
