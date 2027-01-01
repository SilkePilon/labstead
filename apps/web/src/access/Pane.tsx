import type { Account } from '@labstead/protocol';
import { useState } from 'react';
import { useModels } from '../assistant/Menus';
import { useFormat } from '../format';
import { faultOf, run } from '../live/call';
import { saveSettings, useTasks } from '../live/hooks';
import { Act } from '../ui/act';
import { Copy } from '../ui/copy';
import { Switch } from '../ui/light';
import { HeadLight, Mark } from '../ui/shining';
import { Sure } from '../ui/sure';
import { book, change, load, remove, welcome } from './accounts';
import { Board } from './Board';
import { Levels } from './Levels';
import { Mail } from './Mail';
import { Name } from './Name';
import { Scope } from './Scope';
import { see } from './seat';
import { isIdle, logoOf, onDay, seenText, signsIn } from './words';

export const iconOf = ({ kind }: Account) => (kind === 'assistant' ? 'ai' : kind === 'agent' ? 'code' : undefined);
export const useBusy = (id: string) => useTasks().some(({ by, state }) => by.id === id && state === 'busy');

async function turn(account: Account, on: boolean) {
  try {
    if (account.id === 'chat' || on) await saveSettings({ assistant: { on } });
    if (account.id !== 'chat' || account.paused) await change(account, { paused: !on });
    await load();
  } catch (error) {
    book.set({ fault: faultOf(error) });
  }
}

function Link({ account, link }: { account: Account; link?: string }) {
  const invited = Boolean(account.invited);
  const make = async () => {
    const answer = await run('access.code', { id: account.id });
    welcome(
      { ...account, ...(invited && { invited: { until: answer.until } }) },
      { text: answer.link, until: answer.until },
    );
  };
  if (link) return <Copy main label={invited ? 'Copy invite link' : 'Copy login link'} text={link} />;
  return (
    <Act
      id={`link-${account.id}`}
      main={invited}
      label={invited ? 'Create invite link' : 'Create login link'}
      done="Created"
      start={make}
    />
  );
}

export function Pane({
  account,
  off,
  fresh,
  link,
  mails,
  onGone,
}: {
  account: Account;
  off: boolean;
  fresh: boolean;
  link?: string;
  mails: string | null;
  onGone: () => void;
}) {
  const format = useFormat();
  const { current } = useModels();
  const [name, setName] = useState(account.name);
  const busy = useBusy(account.id);
  const { kind, invited } = account;
  const assistant = kind === 'assistant';
  const seen = see(
    account.id,
    kind,
    account,
    off ? (account.paused ? 'Access is paused' : 'Turned off in the settings') : '',
  );
  const put = (next: Parameters<typeof change>[1]) => void change(account, next);
  const via = assistant ? (current?.name ?? 'No model connected') : signsIn(account);
  return (
    <article className="up-pane">
      <div className="up-scroll acc">
        <header className="up-head">
          {!off && !invited && <HeadLight done={fresh} />}
          <Mark
            logo={assistant ? current?.logo : logoOf(account)}
            icon={iconOf(account)}
            name={account.name}
            size={54}
            busy={busy && !off}
          />
          <span className="text">
            {assistant ? (
              <h3 className="cut">{account.name}</h3>
            ) : (
              <Name
                value={name}
                onValue={setName}
                onLeave={() => {
                  const next = name.trim();
                  if (next && next !== account.name) put({ name: next });
                  else setName(account.name);
                }}
              />
            )}
            <span>{via}</span>
          </span>
          {assistant ? (
            <Switch checked={!off} onCheckedChange={(next) => void turn(account, next)} aria-label={account.name} />
          ) : (
            <span className="up-age">
              <b className={isIdle(account) && !off ? 'look' : undefined}>
                {invited
                  ? 'Not signed in yet'
                  : off
                    ? account.paused
                      ? 'Paused'
                      : 'Off'
                    : account.seen === null
                      ? 'Not used yet'
                      : `Active ${seenText(account.seen).toLowerCase()}`}
              </b>
              <span>Added {onDay(account.added, format)}</span>
            </span>
          )}
        </header>
        <div className="acc-dim" data-off={off || undefined} inert={off}>
          <Levels seen={seen} onPick={(level) => level !== account.level && put({ level })} />
        </div>
        {kind === 'user' && (mails || account.mail) && (
          <Mail value={account.mail ?? ''} provider={mails} onPick={(mail) => put({ mail })} />
        )}
        <Board seen={seen} off={off} onChange={put} />
        <Scope apps={account.apps} fixed={off} onChange={(apps) => put({ apps })} />
      </div>
      {!assistant && (
        <footer className="up-foot">
          {!invited && (
            <button type="button" className="act" onClick={() => put({ paused: !account.paused })}>
              {account.paused ? 'Resume access' : 'Pause access'}
            </button>
          )}
          {kind === 'user' && !off && <Link account={account} link={link} />}
          {link && <span className="acc-once">Works once, for {invited ? '24 hours' : '1 hour'}</span>}
          <Sure
            className="up-quiet"
            label={`Remove ${kind}`}
            sure="Confirm removal"
            run={() => {
              void remove(account.id);
              onGone();
            }}
          />
        </footer>
      )}
    </article>
  );
}
