import type { FaceProps } from '../kit';
import { Empty, Face } from '../parts';
import { LampButton } from './lamp-button';
import { RoomButton } from './room-button';
import { useLights } from './use-lights';

const LONG = 8;
export default function Lights({ size }: FaceProps) {
  const { list, rooms, on, state } = useLights();
  const count = size === '2x2' ? 8 : 4;
  const lit = rooms
    .map(({ name, lamps }) => ({ name, lamps: lamps.filter(({ type }) => type !== 'plug' && type !== 'group') }))
    .filter(({ lamps }) => lamps.length);
  const perRoom = list.length > count && lit.length > 1;
  const shown = (perRoom ? lit : list).slice(0, count);
  const stacked = perRoom || shown.some(({ name }) => name.length > LONG);
  return (
    <Face icon="ceiling" title="Lights" aside={list.length ? (on ? `${on} on` : 'All off') : undefined}>
      {list.length ? (
        <ul
          className={`lamps${stacked ? ' stacked' : ''}`}
          style={{ gridTemplateRows: `repeat(${count / 2}, minmax(0, 1fr))` }}
        >
          {perRoom
            ? lit.slice(0, count).map(({ name, lamps }) => (
                <li key={name}>
                  <RoomButton room={name} lamps={lamps} />
                </li>
              ))
            : list.slice(0, count).map((lamp) => (
                <li key={lamp.id}>
                  <LampButton lamp={lamp} />
                </li>
              ))}
        </ul>
      ) : (
        state !== 'loading' && <Empty>No lights found</Empty>
      )}
    </Face>
  );
}
