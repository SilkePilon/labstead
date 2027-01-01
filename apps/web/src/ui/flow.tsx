import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { hex } from '../dither/engine';
import { tide } from '../dither/tide';
import { useTint } from '../state/look';
import { Icon, type IconName } from './icon';

export function Tide({ count = 1, at, cheer }: { count?: number; at: number; cheer?: number }) {
  const tint = useTint();
  const host = useRef<HTMLDivElement>(null);
  const light = useRef<ReturnType<typeof tide> | null>(null);
  useLayoutEffect(() => {
    const made = tide(host.current!, hex(tint), count);
    light.current = made;
    return () => made.stop();
  }, [count]);
  useLayoutEffect(() => light.current?.tone(hex(tint)), [tint]);
  useLayoutEffect(() => light.current?.to(at), [at, count]);
  useLayoutEffect(() => {
    if (cheer !== undefined) light.current?.cheer(cheer);
  }, [cheer !== undefined]);
  return <div ref={host} className="plot tide" aria-hidden />;
}

export interface FlowStep {
  name: string;
  doing: string;
  icon: IconName;
}
export function Flow({
  steps,
  at,
  tight,
  children,
}: {
  steps: FlowStep[];
  at: number;
  tight?: boolean;
  children?: ReactNode;
}) {
  const done = at >= steps.length;
  return (
    <div className={`flow${tight ? ' tight' : ''}`} data-done={done || undefined}>
      <ol aria-label="Progress">
        {steps.map(({ name, doing, icon }, i) => {
          const state = i < at ? 'past' : i === at ? 'now' : 'later';
          return (
            <li key={name} data-state={state} aria-current={state === 'now' ? 'step' : undefined}>
              <span className="flow-word">
                <Icon
                  key={state === 'past' ? 'check' : icon}
                  name={state === 'past' ? 'check' : icon}
                  size={17}
                  weight={state === 'past' ? 2 : undefined}
                />
                <span className="flow-text">
                  <span aria-hidden={state === 'now'}>{name}</span>
                  <span aria-hidden={state !== 'now'}>{doing}</span>
                </span>
              </span>
              <Tide at={i < at ? 1 : i === at ? 0 : -1} cheer={done ? 0.15 + i * 0.34 : undefined} />
            </li>
          );
        })}
      </ol>
      {children && <div className="flow-end">{children}</div>}
    </div>
  );
}
