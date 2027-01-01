import type { Account, AccountKind } from '@labstead/protocol';
import { useEffect, useRef } from 'react';
import { useModels } from '../assistant/Menus';
import { Icon } from '../ui/icon';
import { Mark } from '../ui/shining';
import { iconOf, useBusy } from './Pane';
import { isIdle, levelText, logoOf, seenText } from './words';

const groups: [kind: AccountKind, name: string, add?: [id: string, label: string]][] = [
  ['user', 'Users', ['invite', 'Invite user']],
  ['assistant', 'Assistant'],
  ['agent', 'Agents', ['connect', 'Connect agent']],
];

function Row({
  account,
  off,
  on,
  done,
  logo,
  onPick,
}: {
  account: Account;
  off: boolean;
  on: boolean;
  done: boolean;
  logo?: string;
  onPick: () => void;
}) {
  const busy = useBusy(account.id);
  return (
    <button type="button" className="up-line" aria-current={on} data-off={off || undefined} onClick={onPick}>
      <Mark
        logo={account.kind === 'assistant' ? logo : logoOf(account)}
        icon={iconOf(account)}
        name={account.name}
        size={38}
        busy={busy && !off}
        done={done}
      />
      <span className="text">
        <b className="cut">{account.name}</b>
        <span className="cut">{levelText(account, off)}</span>
      </span>
      {!off && !account.invited && (
        <span className={`up-when tab${isIdle(account) ? ' look' : ''}`}>{seenText(account.seen)}</span>
      )}
    </button>
  );
}

export function List({
  all,
  who,
  isOff,
  fresh,
  helps,
  onPick,
}: {
  all: readonly Account[];
  who: string | null;
  isOff: (account: Account) => boolean;
  fresh: string | null;
  helps: boolean;
  onPick: (id: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const { current } = useModels();
  useEffect(() => {
    box.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
  }, [who]);
  return (
    <div ref={box} className="up-list">
      {groups.map(([kind, name, more]) => {
        const add = kind === 'agent' && !helps ? undefined : more;
        const list = all.filter((account) => account.kind === kind);
        if (!list.length && !add) return null;
        return (
          <section key={kind}>
            <h3 className="sub">{name}</h3>
            {list.map((account) => (
              <Row
                key={account.id}
                account={account}
                off={isOff(account)}
                on={account.id === who}
                done={account.id === fresh}
                logo={current?.logo}
                onPick={() => onPick(account.id)}
              />
            ))}
            {add && (
              <button
                type="button"
                className="up-line acc-add"
                aria-current={who === add[0]}
                onClick={() => onPick(add[0])}
              >
                <span className="acc-plus">
                  <Icon name="plus" size={18} />
                </span>
                <b>{add[1]}</b>
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}
