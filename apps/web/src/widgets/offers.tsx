import { useWork } from '../live/action';
import { run } from '../live/call';
import { useMe } from '../live/hooks';
import { type AnyItem, actionsFor, type Offer } from '../live/kinds';
import { ActFace } from '../ui/act';

interface Target {
  kind: string;
  id: string;
}
export const runOn = (action: string, on: Target, input: Record<string, unknown> = {}) =>
  run('actions.run', { action, kind: on.kind, id: on.id, input });
export function useOfferOf() {
  const me = useMe();
  return (item: object, id: string): Offer | undefined => {
    const own = item as AnyItem;
    if (own.cannot?.includes(id)) return undefined;
    return actionsFor(own).find((offer) => offer.id === id && me?.can[offer.permission] !== 'block');
  };
}

export const useEach = (key: string, action: string, on: readonly Target[]) =>
  useWork(`each ${action} ${key}`, async () => {
    const tasks = await Promise.all(on.map((item) => runOn(action, item)));
    return tasks.at(-1);
  });
export function ActEach({
  id,
  action,
  on,
  ...look
}: {
  id: string;
  action: string;
  on: readonly Target[];
  label: string;
  done?: string;
  main?: boolean;
  sure?: boolean;
}) {
  return <ActFace work={useEach(id, action, on)} {...look} />;
}

export function ActOn({
  action,
  on,
  input,
  part = '',
  ...look
}: {
  action: string;
  on: Target;
  input?: Record<string, unknown>;
  part?: string;
  label: string;
  done?: string;
  main?: boolean;
  sure?: boolean;
}) {
  return <ActFace work={useWork(`${action} ${on.kind}/${on.id} ${part}`, () => runOn(action, on, input))} {...look} />;
}
