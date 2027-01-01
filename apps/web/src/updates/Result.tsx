import type { UpdateEffect, UpdateTarget } from '@labstead/protocol';
import { useState } from 'react';
import { Area } from '../dither/charts';
import { type Format, useFormat } from '../format';
import { Light, useGlow } from '../ui/light';
import { RED } from './Marks';
import { type Metric, useMeasured } from './measured';

const metrics: { id: Metric; name: string; text: (value: number, format: Format) => string }[] = [
  { id: 'memory', name: 'Memory', text: (value, format) => format.memory(value) },
  { id: 'errors', name: 'Errors', text: (value, format) => `${format.count(Math.round(value))} / h` },
  { id: 'response', name: 'Response time', text: (value) => `${Math.round(value).toLocaleString('en-US')} ms` },
];
function Change({ was, is, text }: { was: number | null; is: number; text: (value: number) => string }) {
  if (was === null) return 'Not measured before';
  const part = was ? Math.round((is / was - 1) * 100) : 0;
  if (was === is || (was && Math.abs(part) < 2)) return 'No change';
  if (!part) return `${text(was)} before`;
  return (
    <>
      {part > 0 ? '+' : '−'}
      {Math.abs(part)}%<span className="up-from"> from {text(was)}</span>
    </>
  );
}

const EDGE = 0.88;
const fromBelow = (_: number, v: number) => (v < EDGE ? 0 : 0.2 + (0.6 * (v - EDGE)) / (1 - EDGE));
const LATE = 0.7;
export function Result({
  target,
  machines = [],
  at,
  effect,
  broke = false,
}: {
  target: UpdateTarget;
  machines?: readonly string[];
  at: number;
  effect?: UpdateEffect;
  broke?: boolean;
}) {
  const format = useFormat();
  const look = useGlow(fromBelow);
  const hot = useGlow(fromBelow, RED);
  const { values, numbers, mark, any, fresh } = useMeasured(target, machines, at, effect);
  const [picked, setMetric] = useState<Metric | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  if (!any) return null;
  const known = (metric: Metric) => numbers[metric].some((value) => value !== null);
  const shown = target.kind === 'app' || target.kind === 'site' ? metrics : metrics.filter(({ id }) => known(id));
  const worse = broke && (numbers.errors[1] ?? 0) > (numbers.errors[0] ?? 0);
  const metric = picked ?? (worse ? 'errors' : (shown.find(({ id }) => known(id))?.id ?? 'memory'));
  const spec = metrics.find(({ id }) => id === metric)!;
  const line = values[metric];
  const top = Math.max(...line.map((value) => value ?? 0), 1) * 1.35;
  const value = hover === null ? null : (line[Math.round(hover * (line.length - 1))] ?? null);
  return (
    <div className="up-result">
      <div className="up-before" role="group" aria-label="Before and after">
        {shown.map(({ id, name, text }) => {
          const [was, is] = numbers[id];
          const bad = worse && id === 'errors';
          return (
            <button key={id} type="button" aria-pressed={id === metric} onClick={() => setMetric(id)}>
              <Light on={id === metric} look={bad ? hot : look} />
              <span>{name}</span>
              <b className="tab">{is !== null ? text(is, format) : fresh ? 'Measuring…' : 'No data'}</b>
              <span className={`cut tab${bad ? ' stop' : ''}`}>
                {is === null ? (
                  was === null ? (
                    'Not measured'
                  ) : (
                    `${text(was, format)} before`
                  )
                ) : (
                  <Change was={was} is={is} text={(one) => text(one, format)} />
                )}
              </span>
            </button>
          );
        })}
      </div>
      <div className="up-chart">
        <Area
          values={line.length ? line : [null, null]}
          top={top}
          mark={mark}
          hover={hover}
          onHover={setHover}
          tone={worse && metric === 'errors' ? RED : undefined}
          className="up-area"
        />
        <span
          className="up-flag"
          style={mark > LATE ? { right: `calc(${(1 - mark) * 100}% + 10px)` } : { left: `calc(${mark * 100}% + 10px)` }}
        >
          {hover === null
            ? 'Update'
            : `${value === null ? 'No data' : spec.text(value, format)}, ${hover < mark ? 'before' : 'after'}`}
        </span>
      </div>
    </div>
  );
}
