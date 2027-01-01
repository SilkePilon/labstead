import type { TaskLine, TaskLog } from '@labstead/protocol';
import { useEffect, useRef, useState } from 'react';
import { faultOf, run } from '../live/call';
import { useLost } from '../live/hooks';

const PAGE = 2000;
const AGAIN = 4000;

interface Read {
  id?: string;
  lines: readonly TaskLine[];
  fault?: string;
}
const nothing: Read = { lines: [] };

export function useLines(log: TaskLog | undefined, on: boolean) {
  const lost = useLost();
  const [read, setRead] = useState<Read>(nothing);
  const [turn, setTurn] = useState(0);
  const busy = useRef(false);
  const { id, lines: total = 0 } = log ?? {};
  const known = read.id === id ? read : nothing;
  const last = known.lines.at(-1)?.at ?? 0;

  useEffect(() => {
    if (!on || !id || lost || busy.current || last >= total) return;
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    busy.current = true;
    run('tasks.log', { id, after: last, limit: PAGE })
      .then(
        ({ lines }) => {
          if (!gone) setRead({ id, lines: [...known.lines, ...lines] });
        },
        (error) => {
          if (gone) return;
          setRead({ ...known, id, fault: faultOf(error) });
          timer = setTimeout(() => setTurn((n) => n + 1), AGAIN);
        },
      )
      .finally(() => {
        busy.current = false;
      });
    return () => {
      gone = true;
      busy.current = false;
      clearTimeout(timer);
    };
  }, [on, id, lost, last, total, turn]);

  return known;
}
