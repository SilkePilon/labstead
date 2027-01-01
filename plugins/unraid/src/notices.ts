import type { Draft, Item, issue } from '@labstead/sdk';
import { ask, bareId, change } from './graph.ts';
import type { NasLab } from './options.ts';
import type { Notice } from './shapes.ts';

const levels: Record<string, 'look' | 'bad'> = { WARNING: 'look', ALERT: 'bad' };
const LIST = 'list(filter: { type: UNREAD, offset: 0, limit: 100 })';
const LONGEST = 240;
const knownOtherwise = /version update|update available|disk utili[sz]ation|temperature/i;

const plain = (text: string) =>
  text
    .replace(/<[^>]+>/g, ' ')
    .replace(/^(warning|alert|notice) \[[^\]]*\]\s*[-:]?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();

export function issueOf(one: Notice, now: number): Draft<typeof issue> | undefined {
  const level = levels[one.importance];
  const [title, subject, description] = [one.title, one.subject, one.description].map(plain);
  if (!level || knownOtherwise.test(`${one.title} ${one.subject}`)) return undefined;
  const why = [...new Set([subject, description])].filter((text) => text && text !== title).join('. ');
  const since = Date.parse(one.timestamp ?? '');
  return {
    id: bareId(one.id),
    name: title || subject || 'Unraid',
    machine: 'system',
    level,
    why: why.slice(0, LONGEST) || undefined,
    since: Number.isNaN(since) ? now : since,
    cannot: ['mute', 'unmute'],
  };
}

export async function collectNotices(lab: NasLab) {
  const { notifications } = await ask<{ notifications: Record<string, Notice[]> }>(lab, 'notices', {
    notifications: {
      [LIST]: {
        id: true,
        title: true,
        subject: true,
        description: true,
        importance: true,
        timestamp: true,
      },
    },
  });
  return { issue: (notifications?.list ?? []).flatMap((one) => issueOf(one, Date.now()) ?? []) };
}

export async function archive(lab: NasLab, item: Pick<Item, 'id'>) {
  await change(lab, 'mutation ($id: PrefixedID!) { archiveNotification(id: $id) { id } }', { id: item.id });
  lab.refresh('notices');
}
