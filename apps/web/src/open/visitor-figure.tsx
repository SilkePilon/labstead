import { useState } from 'react';
import { Bars } from '../dither/charts';
import { DAY, useFormat } from '../format';
import { Tabs } from '../ui/tabs';
import { Axis } from './period';
import { useRises } from './rises';

const spans = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
] as const;
export type Span = (typeof spans)[number]['value'];
export const SpanTabs = ({ value, onPick }: { value: Span; onPick: (span: Span) => void }) => (
  <Tabs
    size="sm"
    label="Period"
    wheel="down"
    options={[...spans]}
    value={value}
    onValueChange={(next) => onPick(next as Span)}
  />
);
const sentences: Record<Span, string> = { day: 'in 24 hours', week: 'in 7 days', month: 'in 30 days' };
export function useVisitorFigure({ ids, span, today }: { ids: string[]; span: Span; today?: number }) {
  const format = useFormat();
  const [hover, setHover] = useState<number | null>(null);
  const { values, from, to, step, total, state } = useRises(
    ids.map((id) => ({ kind: 'site', id, field: 'visitors' })),
    span,
  );
  const at = hover === null ? undefined : values[hover];
  const shown = hover === null ? (total ?? today) : (at ?? 0);
  return {
    loading: state === 'loading',
    figure: (
      <p className="big tab">
        {shown === undefined ? '–' : format.count(Math.round(shown))}
        <small>
          visitors{' '}
          {hover === null
            ? total === undefined
              ? 'today'
              : sentences[span]
            : format.at(from + hover * step, step < DAY ? DAY : 30 * DAY)}
        </small>
      </p>
    ),
    chart: total !== undefined && (
      <>
        <Bars
          className="chart visit-chart"
          stacks={values.map((value, i) => ({ key: String(i), parts: [{ value: value ?? 0, tone: 'tint' }] }))}
          hover={hover}
          onHover={setHover}
        />
        <Axis period={span} from={from} to={to} />
      </>
    ),
  };
}
