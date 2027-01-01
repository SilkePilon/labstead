import type { Draft, Item, issue } from '@labstead/sdk';
import type { NasLab } from './options.ts';
import { use } from './session.ts';
import type { Alert } from './shapes.ts';

const levels: Record<string, 'look' | 'bad'> = {
  WARNING: 'look',
  ERROR: 'bad',
  CRITICAL: 'bad',
  ALERT: 'bad',
  EMERGENCY: 'bad',
};
const knownOtherwise = /^(VolumeStatus|ZpoolCapacity|HasUpdate|AppUpdate)/;
const LONGEST = 240;

export const titleOf = (klass: string) => {
  const words = klass
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .split(' ')
    .map((word) => (/^[A-Z]+$/.test(word) ? word : word.toLowerCase()))
    .join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .replace(/\.{2,}$/, '.')
    .trim();

export function issueOf(alert: Alert): Draft<typeof issue> | undefined {
  const level = levels[alert.level];
  if (!level || alert.dismissed || knownOtherwise.test(alert.klass)) return undefined;
  return {
    id: alert.uuid,
    name: titleOf(alert.klass),
    machine: 'system',
    level,
    why: plain(alert.formatted ?? alert.text).slice(0, LONGEST),
    since: alert.datetime.$date,
    cannot: ['mute', 'unmute'],
  };
}

export const collectAlerts = (lab: NasLab) =>
  use(lab, async (session) => ({
    issue: (await session.call<Alert[]>('alert.list')).flatMap((alert) => issueOf(alert) ?? []),
  }));

export const dismiss = (lab: NasLab, item: Pick<Item<typeof issue>, 'id'>) =>
  use(lab, async (session) => {
    await session.call('alert.dismiss', item.id);
    lab.refresh('alerts');
  });
