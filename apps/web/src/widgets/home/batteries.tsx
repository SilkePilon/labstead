import { Meter } from '../../dither/charts';
import { useItems, useSettings } from '../../live/hooks';
import { Name } from '../../ui/name';
import type { FaceProps } from '../kit';
import { AMBER } from '../machines/lib';
import { Big, Empty, Face, Foot } from '../parts';

const LOW = 20;
export function useBatteries() {
  const limit = useSettings()?.limits.battery ?? LOW;
  const { items, state } = useItems('sensor');
  const list = items
    .filter(({ battery }) => battery !== undefined)
    .sort((a, b) => a.battery! - b.battery! || a.name.localeCompare(b.name));
  return { list, low: list.filter(({ battery }) => battery! < limit).length, limit, state };
}
export default function Batteries({ size }: FaceProps) {
  const { list, low, limit, state } = useBatteries();
  const first = list[0];
  const head = { icon: 'battery', title: 'Sensor batteries' } as const;
  if (!first) return <Face {...head}>{state !== 'loading' && <Empty>No batteries found</Empty>}</Face>;
  const toneOf = (battery: number) => (battery < limit ? AMBER : undefined);
  if (size === '1x1')
    return (
      <Face {...head}>
        <Big value={Math.round(first.battery!)} unit="%" tone={low ? 'warn' : undefined} />
        <Meter value={first.battery! / 100} tone={toneOf(first.battery!)} className="bar" />
        <Foot left={first.name} />
      </Face>
    );
  return (
    <Face {...head} aside={low ? `${low} low` : 'None low'}>
      <ul className="rank wide-names tab" style={{ gridTemplateRows: 'repeat(4, 1fr)' }}>
        {list.slice(0, 4).map(({ id, name, battery }) => (
          <li key={id}>
            <span className="cut">
              <Name>{name}</Name>
            </span>
            <Meter value={battery! / 100} tone={toneOf(battery!)} rows={3} />
            <b>{Math.round(battery!)}%</b>
          </li>
        ))}
      </ul>
    </Face>
  );
}
