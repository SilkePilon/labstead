import { useState } from 'react';
import { CallFault, faultOf, run } from '../live/call';
import { Icon } from '../ui/icon';
import { AppMark } from '../ui/logo';
import { HeadLight } from '../ui/shining';
import { Field } from '../ui/tabs';
import { welcome } from './accounts';
import { Levels } from './Levels';
import { Name } from './Name';
import { Scope } from './Scope';
import { type Seat, see } from './seat';

export function Invite({ provider, onDone }: { provider: string | null; onDone: (id: string) => void }) {
  const [name, setName] = useState('');
  const [mail, setMail] = useState('');
  const [seat, setSeat] = useState<Seat>({ level: 'guest', marks: {}, apps: [] });
  const [busy, setBusy] = useState(false);
  const [fault, setFault] = useState('');
  const empty = seat.apps?.length === 0;
  const ready = name.trim().length > 0 && !empty && !busy;
  const change = (next: Partial<Seat>) => setSeat((now) => ({ ...now, ...next }));
  const create = async () => {
    if (!ready) return;
    setBusy(true);
    try {
      const { account, link } = await run('access.invite', {
        name: name.trim(),
        ...(mail.trim() && { mail: mail.trim() }),
        ...seat,
      });
      welcome(account, { text: link, until: account.invited!.until });
      onDone(account.id);
    } catch (error) {
      const fields = error instanceof CallFault ? Object.values(error.fields) : [];
      setFault(fields[0] ?? faultOf(error));
      setBusy(false);
    }
  };
  const label = name.trim();
  return (
    <article className="up-pane">
      <div className="up-scroll acc">
        <header className="up-head">
          <HeadLight />
          {label ? (
            <AppMark name={null} label={label} size={54} />
          ) : (
            <span className="acc-plus large">
              <Icon name="user" size={24} />
            </span>
          )}
          <span className="text">
            <Name
              focus
              value={name}
              onValue={(next) => {
                setName(next);
                setFault('');
              }}
              onEnter={create}
            />
          </span>
        </header>
        <Levels
          seen={see('invite', 'user', seat)}
          onPick={(level) => change({ level, marks: {}, apps: level === 'guest' ? [] : null })}
        />
        {provider && (
          <div className="acc-mail">
            <Field label={`Mail address at ${provider} (optional)`} value={mail} onValueChange={setMail} />
          </div>
        )}
        <Scope always apps={seat.apps} onChange={(apps) => change({ apps })} />
      </div>
      <footer className="up-foot">
        <button type="button" className="act main" disabled={!ready} onClick={create}>
          {busy ? 'Creating…' : 'Create invite link'}
        </button>
        <span className={`up-takes${fault ? ' bad' : ''}`} role="status">
          {fault || (!label ? 'Enter a name' : empty ? 'Select at least one app' : 'Expires after 24 hours')}
        </span>
      </footer>
    </article>
  );
}
