import { useMemo } from 'react';
import { useItems } from '../live/hooks';
import { pushView } from '../state/ui';
import { Go } from '../ui/act';
import { Icon } from '../ui/icon';
import { LampButton } from '../widgets/home/lamp-button';
import { SceneButton } from '../widgets/home/scene-button';
import { changeLamp, type Lamp } from '../widgets/home/use-lamp';
import { nameIn, OTHER, useLights } from '../widgets/home/use-lights';
import { useOfferOf } from '../widgets/offers';
import { useMany } from './many';
import { Frame } from './Sheet';

const SCENES = 24;
const SPREAD = 60;
const turnOff = (lamps: readonly Lamp[]) => {
  for (const [i, { id }] of lamps.entries()) setTimeout(() => changeLamp(id, { on: false }), i * SPREAD);
};
export default function Lights() {
  const { rooms, list, on, state, isLit } = useLights();
  const scenes = useItems('scene').items;
  const offerOf = useOfferOf();
  const flat = useMemo(() => rooms.flatMap(({ lamps }) => lamps), [rooms]);
  const many = useMany(flat, 'lights', ({ name, room = OTHER }) => `${name} ${room}`);
  const shown = [...Map.groupBy(many.list, ({ room = OTHER }) => room)];
  const lit = (lamps: readonly Lamp[]) =>
    lamps.filter((lamp) => lamp.type !== 'plug' && isLit(lamp) && offerOf(lamp, 'set'));
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="ceiling" size={18} />}
      title="Lights"
      note={list.length ? (on ? `${on} on` : 'All off') : undefined}
      actions={lit(list).length > 1 && <Go label="Turn all off" run={() => turnOff(lit(list))} />}
      bar={many.bar}
    >
      {scenes.length > 0 && !many.words && (
        <ul className="actions open">
          {scenes.slice(0, SCENES).map((scene) => (
            <li key={scene.id}>
              <SceneButton scene={scene} />
            </li>
          ))}
        </ul>
      )}
      {shown.map(([room, lamps]) => (
        <section key={room} className="room">
          <h3 className="sub">
            {room}
            {lit(lamps).length > 1 && <Go label="Turn off" run={() => turnOff(lit(lamps))} />}
          </h3>
          <ul className="lamps open">
            {lamps.map((lamp) => (
              <li key={lamp.id}>
                <LampButton lamp={lamp} name={nameIn(room, lamp.name)} />
                <button
                  type="button"
                  className="lamp-more"
                  aria-label={`Open ${lamp.name}`}
                  onClick={() => pushView({ name: 'light', id: lamp.id })}
                >
                  <Icon name="sliders" size={16} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!list.length && state !== 'loading' && <p className="none">No lights found</p>}
      {many.end}
    </Frame>
  );
}
