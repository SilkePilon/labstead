import { useEffect } from 'react';
import { DockFrame, named } from '../board/Dock';
import { Button } from '../components/arc/button/button';
import { still } from '../dither/engine';
import { inside, session } from '../live/session';
import { Tabs } from '../ui/tabs';
import { usePagesChoice } from './choice';
import { type StepId, steps } from './steps';
import { finish, goTo, trip, useTripSteps } from './trip';

const SETTLED = 420;
export function Row({ away }: { away: boolean }) {
  const { step, far, busy } = trip.use((now) => now);
  const claimed = session.use((now) => now.boot?.state) === 'setup';
  const list = useTripSteps();
  const pages = usePagesChoice();
  const at = list.findIndex(({ id }) => id === step);
  const last = at === list.length - 1;
  const next = () => {
    if (!inside()) return;
    if (last) void finish(pages);
    else void goTo(list[at + 1]!.id);
  };
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      const on = event.target as HTMLElement;
      if (
        event.key === 'Enter' &&
        !event.defaultPrevented &&
        !on.closest('button, a, input, textarea, select, [role=switch], [role=dialog]')
      )
        next();
    };
    addEventListener('keydown', keys);
    return () => removeEventListener('keydown', keys);
  });
  useEffect(() => {
    const timer = setTimeout(
      () =>
        document
          .querySelector('.setup-tabs [aria-pressed=true]')
          ?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: still() ? 'auto' : 'smooth' }),
      SETTLED,
    );
    return () => clearTimeout(timer);
  }, [step]);
  const isOff = (id: StepId) => steps.findIndex((one) => one.id === id) > far || (id !== 'account' && !claimed);
  return (
    <DockFrame name="setup" label="Setup" away={away}>
      <Tabs
        size="bottom"
        label="Setup"
        className="setup-tabs"
        options={list.map(({ id, name, icon }) => ({
          value: id,
          label: name,
          face: named(icon, name),
          off: isOff(id),
        }))}
        value={step}
        onValueChange={(id) => void goTo(id as StepId)}
      />
      <div className="dock-end">
        <Button disabled={!claimed} loading={busy} onClick={next}>
          {last ? 'Finish setup' : 'Next'}
        </Button>
      </div>
    </DockFrame>
  );
}
