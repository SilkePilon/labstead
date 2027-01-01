import type { Account, Me } from '@labstead/protocol';
import { useState } from 'react';
import { useFormat } from '../format';
import { faultOf, run } from '../live/call';
import { renew } from '../live/session';
import { HeadLight, Mark } from '../ui/shining';
import { Sure } from '../ui/sure';
import { levels } from './abilities';
import { Board } from './Board';
import { Name } from './Name';
import { Own } from './Own';
import { Scope } from './Scope';
import { see } from './seat';
import { Tokens } from './Tokens';
import { onDay } from './words';

const nothing = () => {};
export function OwnPane({ me, account, onName }: { me: Me; account?: Account; onName?: (name: string) => void }) {
  const format = useFormat();
  const [name, setName] = useState(me.name);
  const [fault, setFault] = useState('');
  const owner = me.level === 'owner';
  const level = owner ? 'Owner' : levels.user.find(({ id }) => id === me.level)?.name;
  const seen = see(
    me.id,
    'user',
    { level: me.level, marks: me.can, apps: me.apps },
    owner ? 'The owner has full access' : 'Own access cannot be changed',
  );
  const leave = async () => {
    try {
      await run('login.leave', { everywhere: true });
      await renew();
    } catch (error) {
      setFault(faultOf(error));
    }
  };
  return (
    <article className="up-pane">
      <div className="up-scroll acc">
        <header className="up-head">
          <HeadLight />
          <Mark name={me.name} size={54} />
          <span className="text">
            {onName ? (
              <Name
                value={name}
                onValue={setName}
                onLeave={() => (name.trim() ? name.trim() !== me.name && onName(name.trim()) : setName(me.name))}
              />
            ) : (
              <h3 className="cut">{me.name}</h3>
            )}
            <span>{level}</span>
          </span>
          {account && (
            <span className="up-age">
              <b>Active now</b>
              <span>Added {onDay(account.added, format)}</span>
            </span>
          )}
        </header>
        <Own />
        <Tokens />
        <Board seen={seen} onChange={nothing} />
        <Scope fixed apps={me.apps} onChange={nothing} />
      </div>
      <footer className="up-foot">
        <Sure className="act" label="Sign out everywhere" sure="Confirm sign-out" run={() => void leave()} />
        <span className={`up-takes${fault ? ' bad' : ''}`}>{fault || 'Ends every session, this one too'}</span>
      </footer>
    </article>
  );
}
