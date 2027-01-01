import { Icon } from '../../ui/icon';
import { Light } from '../../ui/light';
import { iconOfLamp, type Lamp, useLamp } from './use-lamp';

const sideways = (level: number) => (u: number) => (u > level ? 0 : 0.34 + 0.54 * (u / level) ** 1.8);
export function LampButton({ lamp, name = lamp.name }: { lamp: Lamp; name?: string }) {
  const { level, word, look, button } = useLamp(lamp, sideways);
  return (
    <button {...button} className={`lamp${level ? ' on' : ''}`}>
      <Light on={level > 0} look={look} />
      <Icon name={iconOfLamp(lamp)} size={18} />
      <span className="cut">{name}</span>
      <b className="tab">{word}</b>
    </button>
  );
}
