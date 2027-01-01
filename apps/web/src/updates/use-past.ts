import type { Past } from '@labstead/protocol';
import { useEffect, useMemo, useRef, useState } from 'react';
import { run } from '../live/call';
import { useCall, useList } from '../live/hooks';
import { useAsk } from './ask';

const PAGE = 200;
const ended = new Set(['installed', 'failed', 'rolledBack', 'rollingBack']);
export function usePast() {
  const waiting = useList('waiting');
  const mark = waiting
    .filter(({ state }) => ended.has(state))
    .map(({ id, state, installedAt }) => `${id} ${state} ${installedAt}`)
    .join();
  const call = useCall('updates.past', { limit: PAGE }, { every: 300_000 });
  const seen = useRef(mark);
  useEffect(() => {
    if (seen.current === mark) return;
    seen.current = mark;
    void call.again();
  }, [mark, call.again]);
  return call;
}

export function useAllPast() {
  const waiting = useList('waiting');
  const { data, state, fault } = usePast();
  const [older, setOlder] = useState<Past[]>([]);
  const [end, setEnd] = useState(false);
  const known = useRef(new Map<string, Past>());
  const { ask, busy } = useAsk();
  const list = useMemo(() => {
    const first = data ?? [];
    const all = new Map([...first, ...older].map((one) => [one.id, one]));
    for (const one of known.current.values())
      if (
        !all.has(one.id) &&
        waiting.some(
          (now) => now.state === 'rollingBack' && now.target.id === one.target.id && now.available === one.available,
        )
      )
        all.set(one.id, one);
    for (const one of all.values()) known.current.set(one.id, one);
    return [...all.values()].sort((a, b) => b.endedAt - a.endedAt);
  }, [data, older, waiting]);
  const more =
    !end && (data?.length ?? 0) >= PAGE
      ? () =>
          ask('older', async () => {
            const next = await run('updates.past', { before: list.at(-1)!.endedAt, limit: PAGE });
            setOlder((now) => [...now, ...next]);
            setEnd(next.length < PAGE);
          })
      : undefined;
  return { list, state, fault, more, busy: Boolean(busy) };
}
