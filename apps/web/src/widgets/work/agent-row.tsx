import { useMemo } from 'react';
import { Working } from '../../dither/busy';
import { useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { Task, type TaskProps } from '../../ui/act';
import type { IconName } from '../../ui/icon';
import { type Source, SourceChip, useSources } from '../source';

export type Agent = ItemOf<'agent'>;
const looks: Record<Agent['state'], [rank: number, icon: IconName, word: string]> = {
  pending: [0, 'clock', 'Waiting for input'],
  running: [1, 'terminal', 'Running'],
  failed: [2, 'alert', 'Failed'],
  scheduled: [3, 'clock', 'Scheduled'],
  succeeded: [4, 'check', 'Completed'],
};
export const wordOfAgent = ({ state }: Agent) => looks[state][2];
export function useAgents() {
  const { items, state } = useItems('agent');
  const sources = useSources(items);
  const list = useMemo(
    () =>
      [...items].sort(
        (a, b) =>
          looks[a.state][0] - looks[b.state][0] || (b.changedAt ?? 0) - (a.changedAt ?? 0) || a.id.localeCompare(b.id),
      ),
    [items],
  );
  const count = (wanted: Agent['state']) => list.filter((agent) => agent.state === wanted).length;
  return { list, running: count('running'), waiting: count('pending'), state, sources };
}
export function AgentRow({
  agent,
  source,
  from,
  size,
  full,
  ...rest
}: { agent: Agent; source?: Source; from?: string; size?: number; full?: boolean } & Pick<
  TaskProps,
  'go' | 'ref' | 'act'
>) {
  const format = useFormat();
  const time = agent.state === 'running' ? (agent.startedAt ?? agent.changedAt) : (agent.changedAt ?? agent.startedAt);
  return (
    <Task
      {...rest}
      lead={
        <SourceChip icon={looks[agent.state][1]} source={source} from={from} size={size}>
          {agent.state === 'running' && <Working />}
        </SourceChip>
      }
      title={agent.name}
      tone={agent.state === 'failed' ? 'bad' : undefined}
      note={full && agent.question ? agent.question : [wordOfAgent(agent), agent.project].filter(Boolean).join(', ')}
      side={time === undefined ? undefined : format.age(time)}
    />
  );
}
