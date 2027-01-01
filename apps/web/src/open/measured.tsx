import { type ReactNode, useState } from 'react';
import { Area } from '../dither/charts';
import { useFormat } from '../format';
import { periods, useSeries } from '../live/series';
import { Axis, sentenceOf, usePeriod, valueAt } from './period';
import { Frame } from './Sheet';

export function Measured({
  kind,
  id,
  lead,
  title,
  note,
  read,
  now,
  facts,
  children,
}: {
  kind: string;
  id: string;
  lead: ReactNode;
  title: string;
  note?: ReactNode;
  now: number | undefined;
  read: (value: number) => [value: string, unit: string];
  facts: [name: string, value: ReactNode][];
  children?: ReactNode;
}) {
  const format = useFormat();
  const { period, zoom, tabs } = usePeriod();
  const [hover, setHover] = useState<number | null>(null);
  const measured = now !== undefined;
  const series = useSeries(kind, measured ? id : undefined, 'value', period);
  const known = series.values.filter((value) => value !== null);
  const low = Math.min(...known);
  const high = Math.max(...known);
  const spread = high - low || Math.abs(high) || 1;
  const at = valueAt(series.values, hover);
  const [value, unit] = measured ? read(at ?? now) : ['–', ''];
  const text = (one: number) => format.join(read(one));
  const all: [string, ReactNode][] = [
    ...(known.length > 1
      ? ([
          ['Lowest', text(low)],
          ['Highest', text(high)],
        ] as [string, ReactNode][])
      : []),
    ...facts,
  ];
  return (
    <Frame loading={series.state === 'loading'} lead={lead} title={title} note={note} actions={measured && tabs}>
      {measured && (
        <>
          <div className="figure">
            <p className="big tab">
              {value}
              <small>{unit}</small>
            </p>
            <p className="figure-line">
              {hover === null
                ? sentenceOf[period]
                : format.at(series.from + (series.to - series.from) * hover, periods[period])}
            </p>
          </div>
          <Area
            values={series.values.map((one) => (one === null ? null : one - low + spread * 0.25))}
            top={spread * 1.4}
            hover={hover}
            onHover={setHover}
            onTurn={zoom}
            className="chart low"
          />
          <Axis period={period} from={series.from} to={series.to} />
        </>
      )}
      <dl className="facts">
        {all
          .filter(([, one]) => one !== undefined)
          .map(([name, one]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd className="cut">{one}</dd>
            </div>
          ))}
      </dl>
      {children}
    </Frame>
  );
}
