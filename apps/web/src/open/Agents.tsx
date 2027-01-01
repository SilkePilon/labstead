import { type Ref, useState } from 'react';
import { useMinute } from '../format';
import { useAction } from '../live/action';
import { ActFace, ActionAct, Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { Logo } from '../ui/logo';
import { Field } from '../ui/tabs';
import { useOffers } from '../widgets/machines/lib';
import type { Source } from '../widgets/source';
import { type Agent, AgentRow, useAgents } from '../widgets/work/agent-row';
import { useMany } from './many';
import { Frame } from './Sheet';

function Answer({ agent, onDone }: { agent: Agent; onDone: () => void }) {
  const [text, setText] = useState('');
  const work = useAction('answer', agent, { text: text.trim() });
  return (
    <li className="answer">
      <Field label="Answer" value={text} onValueChange={setText} onEnter={() => text.trim() && work.run()} focus />
      <ActFace work={work} label="Send" done="Sent" main disabled={!text.trim()} />
      <button type="button" className="act" onClick={onDone}>
        Cancel
      </button>
    </li>
  );
}
function Row({ agent, source, ref }: { agent: Agent; source?: Source; ref?: Ref<HTMLLIElement> }) {
  const offers = useOffers(agent);
  const [open, setOpen] = useState(false);
  const answer = agent.state === 'pending' && offers.get('answer');
  const stop = (agent.state === 'running' || agent.state === 'pending') && offers.get('stop');
  return (
    <>
      <AgentRow
        ref={ref}
        agent={agent}
        source={source}
        full
        act={
          <>
            {stop && <ActionAct action={stop} on={agent} />}
            {answer && !open && (
              <button type="button" className="act main" onClick={() => setOpen(true)}>
                {answer.name}
              </button>
            )}
          </>
        }
      />
      {open && answer && <Answer agent={agent} onDone={() => setOpen(false)} />}
    </>
  );
}
export default function Agents() {
  useMinute();
  const { list, running, waiting, state, sources } = useAgents();
  const many = useMany(list, 'agents', ({ name, project = '' }) => `${name} ${project}`);
  const { only } = sources;
  return (
    <Frame
      loading={state === 'loading'}
      lead={only?.logo ? <Logo name={only.logo} label={only.name} size={22} /> : <Icon name="terminal" size={18} />}
      title="Coding agents"
      note={list.length ? `${running} running${waiting ? `, ${waiting} waiting for input` : ''}` : undefined}
      bar={many.bar}
    >
      <Tasks open>
        {many.list.map((agent) => (
          <Row key={agent.id} agent={agent} source={sources.many ? sources.of(agent) : undefined} />
        ))}
      </Tasks>
      {!list.length && state !== 'loading' && <p className="none">No agents</p>}
      {many.end}
    </Frame>
  );
}
