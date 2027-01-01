import { useState } from 'react';
import { useFormat } from '../format';
import { type Period, periods } from '../live/series';
import { Tabs } from '../ui/tabs';
import { along } from '../ui/wheel';

const ranges = [
  { value: 'hour', label: 'Hour' },
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
];
const spans = ranges.map((range) => range.value as Period);
export function usePeriod(first: Period = 'day') {
  const [period, setPeriod] = useState<Period>(first);
  return {
    period,
    zoom: (steps: number) => setPeriod((now) => along(spans, now, -steps)),
    tabs: (
      <Tabs
        size="sm"
        label="Period"
        wheel="down"
        options={ranges}
        value={period}
        onValueChange={(next) => setPeriod(next as Period)}
      />
    ),
  };
}

export const sentenceOf: Record<Period, string> = {
  hour: 'Last hour',
  day: 'Last 24 hours',
  week: 'Last 7 days',
  month: 'Last 30 days',
};
export function Axis({ period, from, to }: { period: Period; from: number; to: number }) {
  const format = useFormat();
  const count = period === 'week' ? 7 : 6;
  return (
    <div className="axis tab" aria-hidden>
      {Array.from({ length: count }, (_, i) => {
        const u = (i + 0.5) / count;
        return (
          <span key={u} style={{ left: `${u * 100}%` }}>
            {format.tick(from + (to - from) * u, periods[period])}
          </span>
        );
      })}
    </div>
  );
}
export const valueAt = (values: readonly (number | null)[], hover: number | null) =>
  hover === null ? null : (values[Math.round(hover * (values.length - 1))] ?? null);
