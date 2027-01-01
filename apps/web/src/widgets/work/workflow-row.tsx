import { useMemo } from 'react';
import { useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { ActionAct, Task, type TaskProps } from '../../ui/act';
import { useGains } from '../gains';
import { useOffers } from '../machines/lib';
import { type Source, SourceChip, useSources } from '../source';

export type Workflow = ItemOf<'workflow'>;
const order: Record<Workflow['state'], number> = { failed: 0, running: 1, succeeded: 2, scheduled: 2 };
export function useWorkflows() {
  const { items, state } = useItems('workflow');
  const sources = useSources(items);
  const list = useMemo(
    () =>
      [...items].sort(
        (a, b) =>
          Number(b.enabled) - Number(a.enabled) || order[a.state] - order[b.state] || (b.lastAt ?? 0) - (a.lastAt ?? 0),
      ),
    [items],
  );
  const targets = useMemo(
    () => items.filter(({ total }) => total !== undefined).map(({ id }) => ({ kind: 'workflow', id, field: 'total' })),
    [items.map(({ id, total }) => `${id}${total === undefined}`).join()],
  );
  const gains = useGains(targets, 'today');
  const sums = targets.flatMap(({ id }) => gains.total('workflow', id, 'total') ?? []);
  return {
    list,
    failed: list.filter((flow) => flow.enabled && flow.state === 'failed'),
    today: sums.length ? sums.reduce((a, b) => a + b, 0) : undefined,
    state,
    sources,
  };
}
export function WorkflowRow({
  flow,
  source,
  full,
  from,
  size,
  side,
  act,
  ...rest
}: { flow: Workflow; source?: Source; full?: boolean; from?: string; size?: number } & Pick<
  TaskProps,
  'go' | 'ref' | 'side' | 'act'
>) {
  const format = useFormat();
  const failed = flow.enabled && flow.state === 'failed';
  const retry = useOffers(failed ? flow : undefined).get('run');
  const last = flow.lastAt === undefined ? undefined : full ? format.ago(flow.lastAt) : format.age(flow.lastAt);
  return (
    <Task
      {...rest}
      lead={<SourceChip icon="flow" source={source} from={from} size={size} />}
      title={flow.name}
      tone={failed ? 'bad' : flow.enabled ? undefined : 'off'}
      note={failed ? (flow.problem ?? 'Failed') : flow.state === 'running' ? 'Running…' : flow.about}
      side={side ?? (retry ? undefined : flow.enabled ? last : 'Disabled')}
      act={
        <>
          {retry && <ActionAct action={retry} on={flow} label="Retry" done="Succeeded" />}
          {act}
        </>
      }
    />
  );
}
