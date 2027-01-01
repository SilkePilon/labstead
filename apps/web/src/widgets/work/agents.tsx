import { useMinute } from '../../format';
import { listed } from '../../lib/listed';
import { spanOf } from '../../state/boards';
import { opener, Tasks } from '../../ui/act';
import type { FaceProps } from '../kit';
import { Big, Empty, Foot, Under } from '../parts';
import { fitOf } from '../short';
import { SourceFace } from '../source';
import { AgentRow, useAgents } from './agent-row';

export default function Agents({ id, size }: FaceProps) {
  useMinute();
  const { list, running, waiting, state, sources } = useAgents();
  const [w, h] = spanOf(size);
  const at = opener(id);
  const head = { icon: 'terminal', title: 'Coding agents', only: sources.only } as const;
  if (!list.length) return <SourceFace {...head}>{state !== 'loading' && <Empty>No agents</Empty>}</SourceFace>;
  if (w === 1) {
    const projects = new Set(list.flatMap((agent) => (agent.state === 'running' ? (agent.project ?? agent.name) : [])));
    return (
      <SourceFace {...head} title="Agents">
        <Big value={running} unit="running" size={fitOf(running, 'running')} />
        <Under>{projects.size ? listed([...projects]) : 'None active'}</Under>
        <Foot left={waiting ? `${waiting} waiting for input` : undefined} />
      </SourceFace>
    );
  }
  const count = h === 2 ? 5 : 2;
  return (
    <SourceFace {...head} aside={waiting ? `${waiting} waiting` : `${running} running`}>
      <Tasks rows={count}>
        {list.slice(0, count).map((agent) => (
          <AgentRow
            key={agent.id}
            agent={agent}
            source={sources.many ? sources.of(agent) : undefined}
            {...at(agent.id, { name: 'agents' })}
          />
        ))}
      </Tasks>
    </SourceFace>
  );
}
