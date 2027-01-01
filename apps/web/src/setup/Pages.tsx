import { type CSSProperties, useEffect, useMemo } from 'react';
import { PlanOf } from '../board/PlanOf';
import { tints } from '../board/panels';
import { Backdrop } from '../board/Thumb';
import { faultOf } from '../live/call';
import { saveSettings } from '../live/hooks';
import type { Placed, Size } from '../state/boards';
import { useTint } from '../state/look';
import { Go } from '../ui/act';
import { Icon, isIcon } from '../ui/icon';
import { Switch } from '../ui/light';
import { widgets } from '../widgets/registry';
import { usePages } from './choice';
import { trip } from './trip';

function Plan({ id, sizes, on }: { id: string; sizes: Size[]; on: boolean }) {
  const list = useMemo(() => sizes.map((size, i): Placed => ({ id: `${id}-${i}`, kind: '', size })), [id, sizes]);
  return <PlanOf list={list} on={on} />;
}

const warmBoard = () => {
  void import('../assistant/Ask').catch(() => {});
  for (const { Face } of widgets) void Face.load().catch(() => {});
};
export function Pages() {
  useEffect(() => {
    const timer = setTimeout(warmBoard, 600);
    return () => clearTimeout(timer);
  }, []);
  const tint = useTint();
  const { data, state, again } = usePages();
  const off = trip.use((now) => now.off);
  const pages = data ?? [];
  const left = pages.filter(({ id }) => off.includes(id)).length;
  const paint = (accent: string) =>
    saveSettings({ look: { accent } }).catch((error) => trip.set({ fault: faultOf(error) }));
  return (
    <div className="pages-step">
      <div className="card tones" role="group" aria-label="Accent color">
        {tints.map(([value, name]) => (
          <Backdrop
            key={value}
            tone={value}
            peak={0.94}
            label={name}
            on={tint === value}
            onPick={() => void paint(value)}
          />
        ))}
      </div>
      <ul className="page-plans">
        {pages.map(({ id, name, icon, widgets, sizes }, i) => {
          const on = !off.includes(id);
          return (
            <li
              key={id}
              className="card page-plan"
              data-off={!on || undefined}
              style={{ '--i': i + 1 } as CSSProperties}
            >
              <span className="plan-picture">
                <Plan id={id} sizes={sizes} on={on} />
              </span>
              <label>
                <Icon name={isIcon(icon) ? icon : 'pods'} size={18} />
                <b className="cut">{name}</b>
                <span>
                  {widgets} {widgets === 1 ? 'widget' : 'widgets'}
                </span>
                <Switch
                  checked={on}
                  disabled={on && left >= pages.length - 1}
                  onCheckedChange={(next) =>
                    trip.set((now) => ({ off: next ? now.off.filter((one) => one !== id) : [...now.off, id] }))
                  }
                  aria-label={name}
                />
              </label>
            </li>
          );
        })}
      </ul>
      {state === 'lost' && !data && (
        <p className="none">
          Pages could not be read <Go label="Retry" run={() => void again()} />
        </p>
      )}
    </div>
  );
}
