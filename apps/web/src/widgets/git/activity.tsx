import { useMemo, useState } from 'react';
import { Weave } from '../../dither/charts';
import { useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import { serverNow } from '../../live/time';
import type { Cell, Level } from '../../ui/days';
import type { FaceProps } from '../kit';
import { Face } from '../parts';

const DAY = 86_400_000;
const level = (count: number): Level => (count === 0 ? 0 : count < 2 ? 1 : count < 3 ? 2 : count < 5 ? 3 : 4);
export default function Activity({ size }: FaceProps) {
  const format = useFormat();
  const { items } = useItems('change');
  const [over, setOver] = useState<[number, number] | null>(null);
  const small = size === '1x1';
  const weeks = small ? 7 : 17;
  const today = format.dayKey(serverNow());
  const weekday = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const { counts, first } = useMemo(() => {
    const counts = new Map<number, number>();
    let first = 0;
    for (const { at } of items) {
      const back = -format.daysFrom(at);
      counts.set(back, (counts.get(back) ?? 0) + 1);
      first = Math.max(first, back);
    }
    return { counts, first };
  }, [items, format, today]);
  const backOf = (day: number, week: number) => (weeks - 1 - week) * 7 + weekday - day;
  const rows = Array.from({ length: 7 }, (_, day) =>
    Array.from({ length: weeks }, (_, week): Cell | null => {
      const back = backOf(day, week);
      return back < 0 ? null : { level: back > first ? 0 : level(counts.get(back) ?? 0) };
    }),
  );
  const shown = [...counts].reduce((sum, [back, count]) => (back <= backOf(0, 0) ? sum + count : sum), 0);
  const back = over ? backOf(...over) : 0;
  return (
    <Face
      icon="commit"
      title="Activity"
      aside={
        small
          ? shown
          : over
            ? `${format.date(serverNow() - back * DAY)}, ${back > first ? 'no data' : format.plural(counts.get(back) ?? 0, 'change')}`
            : format.plural(shown, 'change')
      }
    >
      <div className={`year${small ? ' small' : ''}`}>
        {!small && (
          <ul>
            <li>Mon</li>
            <li>Wed</li>
            <li>Fri</li>
          </ul>
        )}
        <Weave rows={rows} hover={over} onHover={setOver} />
      </div>
    </Face>
  );
}
