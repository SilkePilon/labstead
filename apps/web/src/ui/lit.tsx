import { Icon, type IconName } from './icon';
import { Light, useGlow } from './light';

export const GREEN = '#7fd6a4';
const rising = (_: number, v: number) => 0.1 + 0.72 * v;
export function LitIcon({ icon, on, tone }: { icon: IconName; on: boolean; tone?: string }) {
  const look = useGlow(rising, tone);
  return (
    <span className="lit-icon">
      <Light on={on} look={look} />
      <Icon name={icon} size={15} />
    </span>
  );
}
