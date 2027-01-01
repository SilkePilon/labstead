import { useMemo } from 'react';
import { ramp } from '../../dither/engine';
import type { Lit } from '../../dither/flip';
import { Icon, type IconName } from '../../ui/icon';
import { Light } from '../../ui/light';
import { useOfferOf } from '../offers';
import { changeLamp, type Lamp, useIsLit, whiteAt } from './use-lamp';

const SPREAD = 40;
const WHITE = 2700;
const guesses: [RegExp, IconName][] = [
  [/living|lounge/i, 'sofa'],
  [/bed|guest|kids|nursery/i, 'bed'],
  [/kitchen|dining/i, 'kitchen'],
  [/bath|shower|toilet/i, 'bath'],
  [/office|study|desk/i, 'desk'],
  [/garden|yard|terrace|balcony|outside/i, 'tree'],
  [/garage/i, 'car'],
  [/hall|entrance|corridor/i, 'door'],
];
const iconOf = (room: string): IconName => guesses.find(([words]) => words.test(room))?.[1] ?? 'ceiling';
const look: Lit = {
  tones: ramp(whiteAt(WHITE)),
  at: (u, _, tick) => (0.34 + 0.5 * u ** 1.8) * (1 + 0.03 * Math.sin(tick * 0.16)),
};

export function RoomButton({ room, lamps }: { room: string; lamps: readonly Lamp[] }) {
  const isLit = useIsLit();
  const offerOf = useOfferOf();
  const usable = useMemo(() => lamps.filter((lamp) => lamp.state === 'online'), [lamps]);
  const lit = usable.filter(isLit);
  const may = usable.some((lamp) => offerOf(lamp, 'set'));
  const word = !usable.length ? 'Offline' : lit.length ? `${lit.length} on` : 'Off';
  const flip = () => {
    for (const [i, { id }] of (lit.length ? lit : usable).entries())
      setTimeout(() => changeLamp(id, { on: !lit.length }), i * SPREAD);
  };
  return (
    <button
      type="button"
      className={`lamp${lit.length ? ' on' : ''}`}
      aria-label={`Lights in ${room}`}
      aria-pressed={lit.length > 0}
      disabled={!may}
      onClick={(event) => {
        event.stopPropagation();
        flip();
      }}
    >
      <Light on={lit.length > 0} look={look} />
      <Icon name={iconOf(room)} size={18} />
      <span className="cut">{room}</span>
      <b className="tab">{word}</b>
    </button>
  );
}
