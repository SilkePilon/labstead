import { type MouseEvent, useEffect, useRef, useState } from 'react';
import { still } from '../dither/engine';
import { PRODUCT } from '../name';
import { type Light as Glow, ui } from '../state/ui';
import { Light, useGlow } from '../ui/light';
import { Big, Face } from '../widgets/parts';

const ON_MS = 1000;
const fromBelow = (_: number, v: number) => 0.08 + 0.84 * v ** 1.4;
export function Dark({ next, onDone }: { next: Glow; onDone: () => void }) {
  const [on, setOn] = useState(false);
  const card = useRef<HTMLButtonElement>(null);
  const look = useGlow(fromBelow);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(onDone, still() ? 0 : ON_MS);
    return () => clearTimeout(timer);
  }, [on]);
  const turn = (event: MouseEvent) => {
    if (on) return;
    const box = card.current!.getBoundingClientRect();
    setOn(true);
    ui.set({
      light: next,
      spark: { x: event.clientX || box.left + box.width / 2, y: event.clientY || box.top + box.height / 2 },
    });
  };
  return (
    <div className="dark">
      <button
        ref={card}
        type="button"
        className={`tile dark-card${on ? ' on' : ''}`}
        role="switch"
        aria-checked={on}
        aria-label={`Set up ${PRODUCT}`}
        onClick={turn}
      >
        <span className="skin" />
        <span className="inside">
          <Face icon="server" title={PRODUCT} className="scene">
            <Light on={on} look={look} />
            <Big value={on ? 'On' : 'Off'} />
          </Face>
        </span>
      </button>
      <button type="button" className="dark-start" tabIndex={-1} onClick={turn}>
        Start setup
      </button>
    </div>
  );
}
