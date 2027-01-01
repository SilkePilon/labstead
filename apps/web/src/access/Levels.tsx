import { Icon } from '../ui/icon';
import { Light, useGlow } from '../ui/light';
import { AMBER } from '../ui/shining';
import { levels } from './abilities';
import type { Seen } from './seat';

export const cardLook = (_: number, v: number) => 0.05 + 0.6 * v ** 5;
export function Levels({ seen, onPick }: { seen: Seen; onPick: (level: string) => void }) {
  const calm = useGlow(cardLook);
  const strong = useGlow(cardLook, AMBER);
  const { changed } = seen;
  return (
    <div className="acc-levels" role="radiogroup" aria-label="Level">
      {levels[seen.kind].map((level) => {
        const on = level.id === seen.level;
        return (
          <button key={level.id} type="button" role="radio" aria-checked={on} onClick={() => onPick(level.id)}>
            <Light on={on} look={level.strong ? strong : calm} />
            <Icon name={level.icon} size={18} />
            <span className="text">
              <b>{level.name}</b>
              <span className="cut">
                {on && changed ? `${changed} ${changed === 1 ? 'exception' : 'exceptions'}` : level.note}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
