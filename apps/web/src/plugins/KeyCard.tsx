import { type CSSProperties, type ReactNode, useState } from 'react';
import { run } from '../live/call';
import { Act } from '../ui/act';
import { GREEN, LitIcon } from '../ui/lit';
import { PluginMark } from './Card';
import { KeyFields, MoreFields } from './Fields';
import { KeyHelp } from './Guide';
import { BusyAct, SignIn } from './SignIn';
import { placeOf, type Target } from './target';
import { type Connect, useConnect } from './use-connect';
import { plural } from './words';

function Unlock({ name, makes, by, other }: { name: string; makes?: string; by: Connect; other: () => void }) {
  const [asked, setAsked] = useState(false);
  const busy = by.step === 'reading';
  if (asked || busy)
    return (
      <div className="ask-key" role="group" aria-label={makes ? `Create key in ${name}` : `Use key from ${name}`}>
        <p>
          {makes
            ? `${makes}. Its key is stored encrypted here.`
            : `Read the key from the files or settings of ${name}? It is stored encrypted here.`}
        </p>
        <div>
          <button type="button" className="act" disabled={busy} onClick={() => setAsked(false)}>
            Cancel
          </button>
          <BusyAct
            busy={busy}
            icon="key"
            label={busy ? (makes ? 'Creating…' : 'Reading key…') : makes ? 'Create key' : 'Use key'}
            run={by.unlock}
          />
        </div>
      </div>
    );
  return (
    <>
      <button type="button" className="act tall sign-in" onClick={() => setAsked(true)}>
        {makes ? `Create key in ${name}` : `Use key from ${name}`}
      </button>
      <button type="button" className="key-help" onClick={other}>
        Enter key
      </button>
    </>
  );
}

export function Connecting({
  target,
  by,
  bare,
  children,
}: {
  target: Target;
  by: Connect;
  bare?: boolean;
  children?: ReactNode;
}) {
  const { found, name, plugin } = target;
  const [typing, setTyping] = useState(false);
  const wrong = by.fault || Object.values(by.faults)[0];
  const joins = found?.join && found.state === 'new';
  const closed = !by.place && found?.state === 'new' && found.closed;
  const unlocks = Boolean(found?.unlock && found.state === 'new' && found.needs.length && !closed);
  const fields = typing || !unlocks;
  const opens = by.free && found?.opens && !wrong;
  return (
    <div className="key-act">
      {closed && <p className="key-note">{closed}</p>}
      {joins ? (
        found.join!.ready ? (
          <BusyAct
            busy={by.step === 'joining'}
            icon="network"
            label={by.step === 'joining' ? 'Joining network…' : `Join network ${found.join!.network}`}
            run={by.join}
          />
        ) : (
          <p className="key-note">Add the network {found.join!.network} to the container of this site</p>
        )
      ) : !fields ? (
        <Unlock name={found?.helper ?? name} makes={found?.makes} by={by} other={() => setTyping(true)} />
      ) : opens ? (
        <BusyAct
          busy={by.step === 'testing'}
          icon="link"
          label={by.step === 'testing' ? 'Connecting…' : 'Connect'}
          run={by.link}
        />
      ) : by.signs && !typing ? (
        <SignIn by={by} name={plugin.name} />
      ) : (
        <KeyFields by={by} name={name} />
      )}
      {wrong && (
        <p className="key-fault" role="alert">
          {wrong}
        </p>
      )}
      {!joins && fields && !by.code && (
        <div className="key-tools">
          {!bare && <KeyHelp target={target} address={by.place} />}
          <MoreFields by={by} name={name} />
        </div>
      )}
      {children}
    </div>
  );
}

const firstUp = (text: string) => text.slice(0, 1).toUpperCase() + text.slice(1);
const noteOf = (target: Target, done: boolean) => {
  const { connection, plugin, found } = target;
  if (done) return connection?.state === 'connecting' ? 'Connecting…' : 'Connected';
  if (connection?.state === 'failed') return 'No connection';
  if (connection?.state === 'refused') return 'Key refused';
  if (found?.apps) return `${plural(found.apps, 'app')} managed in Git`;
  if (found?.join && found.state === 'new') return `Network ${found.join.network}`;
  return (found?.where === 'network' && placeOf(target)) || plugin.what;
};
export function KeyCard({ target, index = 0, extra }: { target: Target; index?: number; extra?: ReactNode }) {
  const by = useConnect(target);
  const { plugin, name, connection } = target;
  const { done } = by;
  const failed = connection && !done && connection.fault && !by.fault;
  return (
    <li className={`tile card key${done ? ' on' : ''}`} style={{ '--i': index } as CSSProperties} data-key={target.key}>
      <div className="skin" />
      <div className="inside">
        <div className="key-head">
          <PluginMark plugin={target.found?.logo ? { ...plugin, logo: target.found.logo } : plugin} size={42} />
          <span className="text">
            <b className="cut">{name}</b>
            <span className={`cut${connection && !done ? ' warn-text' : ''}`}>{noteOf(target, done)}</span>
          </span>
          {done ? <LitIcon icon="check" on tone={GREEN} /> : extra}
        </div>
        {done ? (
          <div className="key-foot">
            <span className="cut">
              {connection?.about ? firstUp(connection.about) : (placeOf(target) ?? plugin.what)}
            </span>
            {connection && !connection.of && (
              <Act
                id={`disconnect ${connection.id}`}
                label="Disconnect"
                done="Disconnected"
                start={() => run('connections.remove', { id: connection.id })}
              />
            )}
          </div>
        ) : (
          <Connecting target={target} by={by}>
            {failed && <p className="key-fault">{connection.fault}</p>}
          </Connecting>
        )}
      </div>
    </li>
  );
}
