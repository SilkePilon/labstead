import { useEffect, useMemo } from 'react';
import { HOUR } from '../format';
import { useDoc, useMay } from '../live/hooks';
import { useBoards, useOffers } from '../state/pages';
import { signal } from '../state/signal';
import { isOffered } from './offer';
import { widgets as known, pluginWidgets } from './registry';

const KEY = 'widgets';
interface Seen {
  since: number;
  ids: string[];
}
const read = (): Seen | undefined => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? undefined;
  } catch {
    return undefined;
  }
};
const seen = signal<{ now?: Seen }>({ now: undefined });
const keep = (now: Seen) => {
  seen.set({ now });
  try {
    localStorage.setItem(KEY, JSON.stringify(now));
  } catch {
    return;
  }
};
export const offeredNow = () => [...known, ...pluginWidgets()].filter((widget) => isOffered(widget.id));

const none: string[] = [];
export function useNews(): string[] {
  const offers = useOffers();
  const kinds = useDoc('kinds');
  const boards = useBoards();
  const may = useMay('pages');
  const now = seen.use((state) => state.now);
  const filled = useMemo(() => {
    const full = new Set(kinds?.flatMap(({ id, count }) => (count > 0 ? [id] : [])));
    return offeredNow().flatMap(({ id, reads }) => (reads[0] && full.has(reads[0]) ? [id] : []));
  }, [offers, kinds]);

  useEffect(() => {
    if (!kinds) return;
    const old = seen.get().now ?? read() ?? { since: Date.now(), ids: [] };
    const isYoung = Date.now() - old.since < HOUR;
    const ids = isYoung ? [...new Set([...old.ids, ...filled])] : old.ids;
    if (!seen.get().now || ids.length !== old.ids.length) keep({ since: old.since, ids });
  }, [filled, kinds]);

  return useMemo(() => {
    if (!now || !may) return none;
    const used = new Set(boards.flatMap(({ widgets }) => widgets.map(({ kind }) => kind)));
    return filled.filter((id) => !now.ids.includes(id) && !used.has(id));
  }, [filled, now, boards, may]);
}
export const seeNews = (ids: readonly string[]) => {
  const { now } = seen.get();
  if (now && ids.length) keep({ ...now, ids: [...new Set([...now.ids, ...ids])] });
};
