import { type ReactNode, useState } from 'react';
import { Working } from '../dither/busy';
import { faultOf, run } from '../live/call';
import { Icon } from '../ui/icon';
import { GREEN, LitIcon } from '../ui/lit';
import { Field } from '../ui/tabs';
import { canMakePasskeys, createPasskey } from './passkey';

const SHORTEST = 12;
export type WaysState = 'ask' | 'busy' | 'done';

function MainFace({ state, typed }: { state: WaysState; typed: boolean }) {
  const sign = typed ? 'key' : 'finger';
  const words = {
    ask: typed ? 'Save password' : 'Create passkey',
    busy: typed ? 'Saving…' : 'Waiting for passkey…',
    done: typed ? 'Password saved' : 'Passkey saved',
  };
  return (
    <span className="act-icon">
      {state === 'ask' ? (
        <Icon name={sign} size={18} />
      ) : state === 'done' ? (
        <LitIcon icon="check" on tone={GREEN} />
      ) : (
        <span className="lit-icon">
          <Working />
          <Icon name={sign} size={15} />
        </span>
      )}
      {words[state]}
    </span>
  );
}

export function Ways({
  passkeys,
  ready,
  ticket,
  onSaved,
  onFault,
  done = false,
  children,
}: {
  passkeys: boolean;
  ready: boolean;
  ticket: () => Promise<string>;
  onSaved: () => void;
  onFault: (text: string) => void;
  done?: boolean;
  children?: (save: (() => void) | undefined) => ReactNode;
}) {
  const offered = passkeys && canMakePasskeys();
  const [typed, setTyped] = useState(!offered);
  const [word, setWord] = useState('');
  const [state, setState] = useState<WaysState>(done ? 'done' : 'ask');
  const open = state === 'ask';
  const complete = ready && (!typed || word.length >= SHORTEST);
  const save = async () => {
    if (!open || !complete) return;
    setState('busy');
    onFault('');
    try {
      const code = await ticket();
      if (typed) await run('login.password', { ticket: code, password: word });
      else await createPasskey(code);
      setState('done');
      onSaved();
    } catch (error) {
      onFault(error instanceof DOMException ? 'The passkey was not confirmed' : faultOf(error));
      setState('ask');
    }
  };
  return (
    <section className="you" data-state={state}>
      {children?.(typed ? undefined : save)}
      {typed && open && (
        <Field
          big
          type="password"
          label={`Password (${SHORTEST} characters or more)`}
          value={word}
          onValueChange={setWord}
          onEnter={save}
          complete="new-password"
        />
      )}
      <div className="you-row">
        <button
          type="button"
          className="act main"
          aria-disabled={!open}
          data-state={open ? undefined : state}
          disabled={open && !complete}
          onClick={save}
        >
          <MainFace state={state} typed={typed} />
        </button>
        {offered && (
          <button type="button" className="act" disabled={!open} onClick={() => setTyped(!typed)}>
            <span className="act-icon">
              <Icon name={typed ? 'finger' : 'key'} size={18} />
              {typed ? 'Use a passkey' : 'Use a password'}
            </span>
          </button>
        )}
      </div>
      {!offered && open && (
        <p className="you-why">
          <Icon name="finger" size={16} />
          {passkeys ? 'This browser does not support passkeys.' : 'Passkeys need an https address.'}
        </p>
      )}
    </section>
  );
}
