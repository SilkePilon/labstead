import type { AgentRequest } from '@labstead/protocol';
import { useEffect, useState } from 'react';
import { tellArrival } from '../access/agents';
import { Levels } from '../access/Levels';
import { type Seat, see } from '../access/seat';
import { faultOf, run } from '../live/call';
import { inside } from '../live/session';
import { Act, Go } from '../ui/act';
import { Icon } from '../ui/icon';
import { Field } from '../ui/tabs';
import { arrival, leaveArrival } from './arrival';
import { Headed } from './Headed';
import { useSignLight } from './light';
import './sign-in.css';

export default function Agent() {
  const query = arrival.use(({ now }) => (now.way === 'agent' ? now.query : ''));
  const on = inside()?.settings.assistant.on ?? false;
  const may = on && inside()?.me.can.access !== 'block';
  const [asked, setAsked] = useState<AgentRequest | null>(null);
  const [name, setName] = useState('');
  const [seat, setSeat] = useState<Seat | null>(null);
  const [refused, setRefused] = useState('');
  const [fault, setFault] = useState('');
  useSignLight();
  useEffect(() => {
    if (!may || !query) return;
    tellArrival();
    run('access.request', { query }).then(
      (request) => {
        setAsked(request);
        setName(request.name);
        setSeat({ level: request.level, marks: request.marks, apps: request.apps });
      },
      (error) => setRefused(faultOf(error)),
    );
  }, [query, may]);
  const answer = async (yes: boolean) => {
    setFault('');
    try {
      const { link } = await run('access.answer', {
        query,
        yes,
        ...(yes && { name: name.trim(), ...seat }),
      });
      location.assign(link);
    } catch (error) {
      setFault(faultOf(error));
      throw error;
    }
  };
  if (!may || refused)
    return (
      <Headed
        title="Connect agent"
        note={refused || (on ? 'This needs the permission “Manage access”' : 'Agents are turned off in the settings')}
      >
        <div className="you-row alone">
          <Go main label="Open the site" run={leaveArrival} />
        </div>
      </Headed>
    );
  if (!asked || !seat) return <Headed title="Connect agent" note="Checking…" children={null} />;
  const some = seat.apps?.length;
  return (
    <Headed
      title={asked.known ? `Reconnect ${asked.known.name}` : `Connect ${asked.name}`}
      note={fault || `Returns to ${asked.address}`}
    >
      <section className="you sign-agent">
        <Field big label="Name" value={name} onValueChange={(next) => setName(next.slice(0, 40))} />
        <Levels seen={see('agent', 'agent', seat)} onPick={(level) => setSeat({ ...seat, level, marks: {} })} />
        {seat.apps && (
          <p className="you-why">
            <Icon name="apps" size={16} />
            {some === 1 ? 'Only 1 app' : `Only ${some} apps`}. Other apps stay hidden.
          </p>
        )}
        <div className="you-row">
          <span className="sign-act" inert={!name.trim()} data-off={!name.trim() || undefined}>
            <Act main id="agent-yes" label="Connect agent" done="Connected" start={() => answer(true)} />
          </span>
          <span className="sign-act">
            <Act id="agent-no" label="Decline" done="Declined" start={() => answer(false)} />
          </span>
        </div>
      </section>
    </Headed>
  );
}
