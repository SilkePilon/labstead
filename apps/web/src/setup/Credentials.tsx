import { useRef } from 'react';
import { KeyCard } from '../plugins/KeyCard';
import { isSettled, isUnplaced, type Target, useAllTargets } from '../plugins/target';
import { useSeek } from '../plugins/use-seek';
import { Icon } from '../ui/icon';

const first = ({ found }: Target) => (found?.apps ? 0 : found?.unlock && found.state !== 'ignored' ? 1 : 2);
export function Credentials() {
  const all = useAllTargets();
  const order = useRef(new Map<string, number>());
  const isShown = (target: Target) => order.current.has(target.key) || !isSettled(target);
  for (const { key } of all.filter(isShown).toSorted((a, b) => first(a) - first(b)))
    if (!order.current.has(key)) order.current.set(key, order.current.size);
  const placeIn = ({ key }: Target) => order.current.get(key)!;
  const targets = all.filter(isShown).toSorted((a, b) => placeIn(a) - placeIn(b));
  useSeek(targets.filter(isUnplaced).map(({ plugin }) => plugin.id));
  if (!targets.length)
    return (
      <div className="card keys-none">
        <Icon name="check" size={22} weight={2} />
        <span>No enabled plugin needs credentials</span>
      </div>
    );
  return (
    <ul className="keys">
      {targets.map((target, i) => (
        <KeyCard key={target.key} target={target} index={i} />
      ))}
    </ul>
  );
}
