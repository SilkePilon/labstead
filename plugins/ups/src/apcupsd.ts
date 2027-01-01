import { HostError } from '@labstead/sdk';
import { numberOf, type Outage, powerOf, type Reading, shareOf } from '../../_ups/reading.ts';
import { countedLines } from './lines.ts';
import type { UpsLab } from './options.ts';

const LOST = ['Power failure.', 'Running on UPS batteries.'];
const BACK = ['Mains returned. No longer on UPS batteries.', 'Power is back. UPS running on mains.'];

const request = (text: string) =>
  new Uint8Array([text.length >> 8, text.length & 255, ...new TextEncoder().encode(text)]);

async function ask(lab: UpsLab, place: string, question: 'status' | 'events'): Promise<string[]> {
  const pipe = await lab.tcp(place, { timeout: '5s' });
  try {
    await pipe.send(request(question));
    const lines: string[] = [];
    for await (const line of countedLines(pipe)) lines.push(line);
    return lines;
  } finally {
    pipe.close();
  }
}

export async function readStatus(lab: UpsLab, place: string): Promise<Record<string, string>> {
  const lines = await ask(lab, place, 'status');
  const values = Object.fromEntries(
    lines.flatMap((line) => {
      const at = line.indexOf(':');
      return at < 0 ? [] : [[line.slice(0, at).trim(), line.slice(at + 1).trim()]];
    }),
  );
  if (!('APC' in values)) throw new HostError('answer', 'This is not an apcupsd server');
  return values;
}

const known = (text: string | undefined) => (text && text !== 'N/A' ? text : undefined);

export function readingOf(values: Record<string, string>): Reading {
  const status = values.STATUS ?? '';
  const has = (flag: string) => status.split(/\s+/).includes(flag);
  const load = shareOf(numberOf(values.LOADPCT));
  const minutes = numberOf(values.TIMELEFT);
  const name = known(values.UPSNAME) ?? known(values.MODEL) ?? 'UPS';
  return {
    id: 'ups',
    name,
    model: known(values.MODEL),
    online: !has('COMMLOST') && !status.includes('NETWORK ERROR') && status !== '',
    onBattery: has('ONBATT'),
    charge: shareOf(numberOf(values.BCHARGE)),
    load,
    power: powerOf(load, numberOf(values.NOMPOWER)),
    runtime: minutes === undefined ? undefined : minutes * 60_000,
    input: numberOf(values.LINEV),
    low: has('LOWBATT'),
    worn: has('REPLACEBATT'),
    overloaded: has('OVERLOAD'),
    testFailed: ['BT', 'NG'].includes(values.SELFTEST ?? ''),
  };
}

export const readApcupsd = async (lab: UpsLab, place: string): Promise<Reading[]> => [
  readingOf(await readStatus(lab, place)),
];

const timeOf = (line: string) => {
  const [, day, clock, zone] = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) ([+-]\d{4})/.exec(line) ?? [];
  return day ? Date.parse(`${day}T${clock}${zone!.slice(0, 3)}:${zone!.slice(3)}`) : undefined;
};

export function outagesOf(lines: string[]): Outage[] {
  const outages: Outage[] = [];
  for (const line of lines) {
    const at = timeOf(line);
    if (at === undefined) continue;
    const open = outages.find(({ endedAt }) => endedAt === undefined);
    if (!open && LOST.some((text) => line.includes(text))) outages.push({ ups: 'ups', at });
    if (open && BACK.some((text) => line.includes(text))) open.endedAt = at;
  }
  return outages;
}

export const readOutages = async (lab: UpsLab, place: string): Promise<Outage[]> =>
  outagesOf(await ask(lab, place, 'events'));
