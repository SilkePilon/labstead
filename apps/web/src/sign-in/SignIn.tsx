import type { SignInFailure } from '@labstead/protocol';
import { useState } from 'react';
import { Working } from '../dither/busy';
import { faultOf, run } from '../live/call';
import { renew, session } from '../live/session';
import { Icon, type IconName } from '../ui/icon';
import { Field } from '../ui/tabs';
import { arrival, enterWith, keepArrival, takeFailure } from './arrival';
import { Headed } from './Headed';
import { useSignLight } from './light';
import { hasPasskeys, signInWithPasskey } from './passkey';
import './sign-in.css';

type Way = 'passkey' | 'password' | 'code' | 'provider';
const failures: Record<SignInFailure, string> = {
  no_account: 'No account has this mail address. Ask for an invite',
  not_verified: 'The sign-in provider did not verify the mail address',
  paused: 'Access is paused',
  failed: 'The sign-in provider could not sign in',
};
const words: Record<Way, { label: string; busy: string; icon: IconName }> = {
  passkey: { label: 'Use a passkey', busy: 'Waiting for passkey…', icon: 'finger' },
  password: { label: 'Sign in', busy: 'Signing in…', icon: 'key' },
  code: { label: 'Continue', busy: 'Checking…', icon: 'forward' },
  provider: { label: '', busy: 'Opening…', icon: 'out' },
};

export default function SignIn() {
  const boot = session.use((now) => now.boot);
  const login = boot?.state === 'login' ? boot : null;
  const agent = arrival.use(({ now }) => now.way === 'agent');
  const ways = login?.ways.filter((one) => one !== 'passkey' || (login.passkeys && hasPasskeys())) ?? [];
  const provider = login?.provider ?? null;
  const first: Way = ways.includes('passkey') ? 'passkey' : ways.length ? 'password' : provider ? 'provider' : 'code';
  const [way, setWay] = useState<Way>(first);
  const [name, setName] = useState('');
  const [word, setWord] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<Way | null>(null);
  const [fault, setFault] = useState(() => {
    const failure = takeFailure();
    return failure ? (failures[failure as SignInFailure] ?? failures.failed) : '';
  });
  useSignLight();
  const ready = way === 'password' ? Boolean(name.trim() && word) : way === 'code' ? code.trim().length > 7 : true;
  const show = (next: Way) => {
    setWay(next);
    setFault('');
  };
  const enter = async (by: Way) => {
    if (busy || (by === way && !ready)) return;
    if (by === 'code') return enterWith(code.trim().replaceAll(/\s+/g, '-'));
    setBusy(by);
    setFault('');
    try {
      if (by === 'provider') {
        keepArrival();
        return location.assign((await run('login.provider', {})).link);
      }
      if (by === 'password') await run('login.enter', { name: name.trim(), password: word });
      else await signInWithPasskey();
      await renew();
    } catch (error) {
      setFault(error instanceof DOMException ? 'The passkey was not confirmed' : faultOf(error));
    }
    setBusy(null);
  };
  const other = way === 'password' ? 'passkey' : 'password';
  const face = (by: Way, label: string) => (
    <span className="act-icon">
      {busy === by ? (
        <span className="lit-icon">
          <Working />
          <Icon name={words[by].icon} size={15} />
        </span>
      ) : (
        <Icon name={words[by].icon} size={18} />
      )}
      {busy === by ? words[by].busy : label}
    </span>
  );
  const note = agent ? `${boot?.look.name}, to connect an agent` : (boot?.look.name ?? '');
  return (
    <Headed title={way === 'code' ? 'Login code' : 'Sign in'} note={fault || note}>
      <form
        className="you"
        onSubmit={(event) => {
          event.preventDefault();
          void enter(way);
        }}
      >
        {way === 'password' && (
          <>
            <Field
              big
              focus
              label="Name"
              value={name}
              onValueChange={setName}
              onEnter={() => void enter(way)}
              complete="username"
            />
            <Field
              big
              type="password"
              label="Password"
              value={word}
              onValueChange={setWord}
              onEnter={() => void enter(way)}
              complete="current-password"
            />
          </>
        )}
        {way === 'code' && (
          <>
            <Field big focus label="Code" value={code} onValueChange={setCode} onEnter={() => void enter(way)} />
            <p className="you-why">
              <Icon name="key" size={16} />
              Codes are made in Users and access, or with “reset-login” on the server.
            </p>
          </>
        )}
        {way !== 'provider' && (
          <div className="you-row">
            <button
              type="submit"
              className="act main"
              aria-disabled={Boolean(busy)}
              data-state={busy === way ? 'busy' : undefined}
              disabled={!ready || (busy !== null && busy !== way)}
            >
              {face(way, words[way].label)}
            </button>
            {way === 'code' ? (
              <button type="button" className="act" onClick={() => show(first)}>
                Back
              </button>
            ) : (
              ways.includes(other) && (
                <button type="button" className="act" disabled={busy !== null} onClick={() => show(other)}>
                  <span className="act-icon">
                    <Icon name={words[other].icon} size={18} />
                    {other === 'passkey' ? 'Use a passkey' : 'Use a password'}
                  </span>
                </button>
              )
            )}
          </div>
        )}
        {provider && way !== 'code' && (
          <div className="you-row">
            <button
              type="button"
              className={`act${way === 'provider' ? ' main' : ' sign-other'}`}
              disabled={busy !== null && busy !== 'provider'}
              data-state={busy === 'provider' ? 'busy' : undefined}
              onClick={() => void enter('provider')}
            >
              {face('provider', `Sign in with ${provider}`)}
            </button>
          </div>
        )}
        {way !== 'code' && (
          <button type="button" className="sign-quiet" disabled={busy !== null} onClick={() => show('code')}>
            Use a login code
          </button>
        )}
      </form>
    </Headed>
  );
}
