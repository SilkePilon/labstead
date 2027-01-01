import { useEffect, useRef } from 'react';
import { useCall, useList } from '../live/hooks';
import { addressField } from '../plugins/target';
import { useCatalog } from '../plugins/use-plugins';
import { useSeek } from '../plugins/use-seek';
import { useImports } from './Importing';
import { type StepId, steps } from './steps';
import { trip } from './trip';
import { useUpdaters } from './Updates';

function Preview({ id }: { id: string }) {
  useCall('imports.preview', { id }, { fresh: 60_000 });
  return null;
}

const placeOf = (step: StepId) => steps.findIndex(({ id }) => id === step);
function Minds() {
  const local = useCatalog().filter((plugin) => plugin.assistant && addressField(plugin));
  useSeek(
    local.map(({ id }) => id),
    false,
  );
  return null;
}

export function Ahead({ step }: { step: StepId }) {
  const offers = useImports();
  const { again } = useUpdaters();
  const linked = useList('connections').filter(({ state }) => state === 'connected').length;
  const before = useRef(linked);
  useEffect(() => {
    if (before.current === linked) return;
    before.current = linked;
    trip.set({ asking: true });
    void again().finally(() => trip.set({ asking: false }));
  }, [linked]);
  const at = placeOf(step);
  if (at >= placeOf('plugins') && at < placeOf('assistant')) return <Minds />;
  if (step !== 'discovery') return null;
  return offers.filter(({ ready, done }) => ready && done === null).map(({ id }) => <Preview key={id} id={id} />);
}
