import { type ComponentType, lazy } from 'react';
import { partMissing } from '../live/fresh';

export const whenIdle = (run: () => void) => {
  const idle = window.requestIdleCallback ?? ((work: () => void) => setTimeout(work, 1200));
  idle(run, { timeout: 4000 });
};

export type Later<P> = ComponentType<P> & { load: () => Promise<void>; ready: () => boolean };
export function later<P extends object>(load: () => Promise<{ default: ComponentType<P> }>): Later<P> {
  let Ready: ComponentType<P> | null = null;
  let work: Promise<{ default: ComponentType<P> }> | null = null;
  const get = () =>
    (work ??= load().then(
      (module) => {
        Ready = module.default;
        return module;
      },
      (error) => {
        work = null;
        void partMissing();
        throw error;
      },
    ));
  const Waits = lazy(get) as unknown as ComponentType<P>;
  const Shown = (props: P) => (Ready ? <Ready {...props} /> : <Waits {...props} />);
  return Object.assign(Shown, { load: () => get().then(() => {}), ready: () => Ready !== null });
}
