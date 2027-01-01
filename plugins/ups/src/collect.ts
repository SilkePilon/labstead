import { itemsOf } from '../../_ups/items.ts';
import { readApcupsd, readOutages } from './apcupsd.ts';
import { readNut } from './nut.ts';
import type { UpsLab } from './options.ts';
import { findServer } from './server.ts';

export async function collectUps(lab: UpsLab) {
  const { type, place } = await findServer(lab);
  if (type === 'nut') return itemsOf(lab, await readNut(lab, place), { controls: Boolean(lab.config.user) });
  const [readings, known] = await Promise.all([readApcupsd(lab, place), readOutages(lab, place)]);
  return itemsOf(lab, readings, { controls: false, known });
}
