import { useItems } from '../../live/hooks';
import { Light } from '../../ui/light';
import type { FaceProps } from '../kit';
import { Big, Empty, Face } from '../parts';
import { iconOfLamp, type Lamp, useLamp } from './use-lamp';

const upwards = (level: number) => {
  const high = 0.34 + 0.6 * level;
  return (_: number, v: number) => 0.88 * Math.max(0, (v - 1 + high) / high) ** 1.5;
};
function Shown({ lamp }: { lamp: Lamp }) {
  const { level, word, look, button } = useLamp(lamp, upwards);
  const percent = word.endsWith('%');
  return (
    <Face icon={iconOfLamp(lamp)} title={lamp.name} className={`scene lamp-card${level ? ' on' : ''}`}>
      <Light on={level > 0} look={look} />
      <Big value={percent ? level : word} unit={percent ? '%' : undefined} size={word.length > 3 ? 32 : undefined} />
      <button {...button} className="lamp-cover" />
    </Face>
  );
}
export default function LampCard({ source }: FaceProps) {
  const { items, state } = useItems('light');
  const lamp = source === undefined ? items[0] : items.find(({ id }) => id === source);
  if (lamp) return <Shown key={lamp.id} lamp={lamp} />;
  return (
    <Face icon="bulb" title="Light">
      {state !== 'loading' && <Empty>Not found</Empty>}
    </Face>
  );
}
