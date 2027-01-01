import { limits } from '@labstead/protocol';
import { useState } from 'react';
import { Area, Meter } from '../dither/charts';
import { useFormat } from '../format';
import { useItems, useSettings } from '../live/hooks';
import { byAge, type Machine, outermost, share, totalsOf, whole } from '../live/lab';
import { periods, useSeriesOf, type Values } from '../live/series';
import { pushView, type View } from '../state/ui';
import { Icon, type IconName } from '../ui/icon';
import { ItemMark } from '../ui/mark';
import { machineWords } from '../widgets/machines/lib';
import { useVolumes } from '../widgets/storage/use-volumes';
import { Axis, usePeriod, valueAt } from './period';
import { Frame } from './Sheet';

type Metric = 'cpu' | 'memory' | 'storage' | 'temperature';
interface Spec {
  title: string;
  icon: IconName;
  field: 'cpu' | 'memoryUsed' | 'diskUsed' | 'temperature';
  weight: (machine: Machine) => number | undefined;
  scale: number;
}
const specs: Record<Metric, Spec> = {
  cpu: { title: 'CPU', icon: 'cpu', field: 'cpu', weight: (machine) => machine.threads ?? 1, scale: 1 },
  memory: { title: 'Memory', icon: 'memory', field: 'memoryUsed', weight: (machine) => machine.memorySize, scale: 100 },
  storage: { title: 'Storage', icon: 'drive', field: 'diskUsed', weight: (machine) => machine.diskSize, scale: 100 },
  temperature: { title: 'Temperature', icon: 'temp', field: 'temperature', weight: () => 1, scale: 1 },
};
const HOT = 85;
const LARGEST = 8;

function mixed(metric: Metric, lines: Values[], machines: readonly Machine[]): Values {
  const { weight, scale } = specs[metric];
  return (lines[0] ?? []).map((_, at) => {
    const known = machines.flatMap((machine, i) => {
      const value = lines[i]?.[at];
      const size = weight(machine);
      return value === null || value === undefined || !size ? [] : [{ value, size }];
    });
    if (!known.length) return null;
    if (metric === 'temperature') return Math.max(...known.map(({ value }) => value));
    const size = known.reduce((sum, one) => sum + one.size, 0);
    return (known.reduce((sum, one) => sum + one.value * (metric === 'cpu' ? one.size : 1), 0) / size) * scale;
  });
}

export default function MetricView({ id }: View) {
  const metric = (Object.hasOwn(specs, id ?? '') ? id : 'cpu') as Metric;
  const spec = specs[metric];
  const format = useFormat();
  const { period, zoom, tabs } = usePeriod();
  const [hover, setHover] = useState<number | null>(null);
  const { items, state } = useItems('machine');
  const machines = outermost(items).filter((machine) => machine[spec.field] !== undefined);
  const online = machines.filter((machine) => machine.state === 'online');
  const hot = useSettings().limits.heat ?? limits.heat;
  const { list: volumes, state: volumeState } = useVolumes();
  const series = useSeriesOf(
    machines.map((machine) => ({ kind: 'machine', id: machine.id, field: spec.field })),
    period,
  );
  const values = mixed(metric, series.values, machines);
  const totals = totalsOf(items);
  const hottest = [...online].sort((a, b) => (b.temperature ?? 0) - (a.temperature ?? 0))[0];
  const now = { cpu: totals.cpu, memory: totals.memory, storage: totals.disk, temperature: hottest?.temperature }[
    metric
  ];
  const shown = hover === null ? now : valueAt(values, hover);
  const heat = metric === 'temperature';
  const lines: Record<Metric, string> = {
    cpu: `${Math.round(((totals.cpu ?? 0) * totals.threads) / 100)} of ${totals.threads} threads in use`,
    memory: `${format.memory(totals.memoryUsed)} of ${format.memory(totals.memorySize)} in use`,
    storage: `${format.bytes(totals.diskUsed)} of ${format.bytes(totals.diskSize)} in use`,
    temperature: hottest ? `Highest on ${hottest.name}. Limit ${format.temperature(hot)}` : '',
  };
  const partOf = (machine: Machine) =>
    heat
      ? ((machine.temperature ?? 0) / HOT) * 100
      : metric === 'cpu'
        ? machine.cpu
        : metric === 'memory'
          ? share(machine.memoryUsed, machine.memorySize)
          : share(machine.diskUsed, machine.diskSize);
  const peak = Math.max(...values.map((value) => value ?? 0), 0);
  const text =
    shown === null || shown === undefined
      ? '–'
      : heat
        ? format.degrees(shown)
        : metric === 'cpu' && shown < 99.5
          ? shown.toFixed(1)
          : Math.round(shown);
  return (
    <Frame
      loading={state === 'loading' || (metric === 'storage' && volumeState === 'loading')}
      lead={<Icon name={spec.icon} size={18} />}
      title={spec.title}
      actions={tabs}
    >
      <div className="figure">
        <p className="big tab">
          {text}
          <small>{heat ? format.degree : '%'}</small>
        </p>
        <p className="figure-line">
          {hover === null ? lines[metric] : format.at(series.from + (series.to - series.from) * hover, periods[period])}
        </p>
      </div>
      <Area
        values={values}
        top={Math.max(heat ? HOT : metric === 'cpu' ? 30 : 50, peak * 1.12)}
        hover={hover}
        onHover={setHover}
        onTurn={zoom}
        className="chart"
      />
      <Axis period={period} from={series.from} to={series.to} />
      <h3 className="sub">By machine</h3>
      <ul className="shares">
        {[...machines].sort(byAge).map((machine) => (
          <li key={machine.id}>
            <button
              type="button"
              className="marked-share"
              onClick={() => pushView({ name: 'machine', id: machine.id })}
            >
              <ItemMark item={machine} size={28} />
              <span className="cut">{machine.name}</span>
              <Meter
                value={machine.state === 'online' || metric === 'storage' ? (partOf(machine) ?? 0) / 100 : 0}
                rows={4}
              />
              <b className={`tab${machine.state === 'offline' ? ' bad' : ''}`}>
                {machine.state !== 'online'
                  ? machineWords[machine.state]
                  : heat
                    ? format.temperature(machine.temperature!)
                    : whole(partOf(machine))}
              </b>
            </button>
          </li>
        ))}
      </ul>
      {metric === 'storage' && volumes.length > 0 && (
        <>
          <h3 className="sub">Largest volumes</h3>
          <ul className="shares">
            {[...volumes]
              .sort((a, b) => b.used - a.used)
              .slice(0, LARGEST)
              .map(({ volume, used, size }) => (
                <li key={volume.id}>
                  <button type="button" onClick={() => pushView({ name: 'volumes', id: volume.id })}>
                    <span className="cut">{volume.name}</span>
                    <Meter value={used / size} rows={4} />
                    <b className="tab">{format.bytes(used)}</b>
                  </button>
                </li>
              ))}
          </ul>
        </>
      )}
    </Frame>
  );
}
