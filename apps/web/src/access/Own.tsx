import { useState } from 'react';
import { Working } from '../dither/busy';
import { useFormat } from '../format';
import { CallFault, faultOf, run } from '../live/call';
import { useCall } from '../live/hooks';
import { useInside } from '../live/session';
import { Icon } from '../ui/icon';
import { Sure } from '../ui/sure';
import { Field } from '../ui/tabs';
import { addPasskey, whyNoPasskeys } from './passkey';
import { onDay } from './words';

const SHORTEST = 12;
function Password({ has, onDone }: { has: boolean; onDone: (saved: boolean) => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [fault, setFault] = useState('');
  const ready = next.length >= SHORTEST && (!has || current.length > 0) && !busy;
  const save = async () => {
    if (!ready) return;
    setBusy(true);
    try {
      await run('access.password', { ...(has && { current }), next });
      onDone(true);
    } catch (error) {
      setFault(error instanceof CallFault && error.fields.next ? error.fields.next : faultOf(error));
      setBusy(false);
    }
  };
  return (
    <div className="own-form">
      {has && (
        <Field
          focus
          type="password"
          label="Current password"
          value={current}
          onValueChange={setCurrent}
          onEnter={save}
          complete="current-password"
        />
      )}
      <Field
        focus={!has}
        type="password"
        label={`New password (${SHORTEST} characters or more)`}
        value={next}
        onValueChange={setNext}
        onEnter={save}
        complete="new-password"
      />
      <div className="own-acts">
        <span className={fault ? 'bad' : undefined} role="status">
          {fault || (has ? 'Other devices are signed out' : '')}
        </span>
        <button type="button" className="act" onClick={() => onDone(false)}>
          Cancel
        </button>
        <button type="button" className="act main" disabled={!ready} onClick={save}>
          {busy ? 'Saving…' : 'Save password'}
        </button>
      </div>
    </div>
  );
}

export function Own() {
  const format = useFormat();
  const secure = useInside((boot) => boot.secure, false);
  const passkeys = useInside((boot) => boot.passkeys, false);
  const { data, again } = useCall('access.methods', {}, { fresh: 0 });
  const [busy, setBusy] = useState(false);
  const [typing, setTyping] = useState(false);
  const [fault, setFault] = useState('');
  const why = whyNoPasskeys({ secure, passkeys });
  const list = data ?? [];
  const has = list.some(({ type }) => type === 'password');
  const attempt = async (work: () => Promise<unknown>) => {
    setFault('');
    try {
      await work();
    } catch (error) {
      setFault(error instanceof DOMException ? 'The passkey was not confirmed' : faultOf(error));
    }
    await again();
  };
  const add = async () => {
    setBusy(true);
    await attempt(addPasskey);
    setBusy(false);
  };
  return (
    <section className="acc-group acc-keys" aria-label="Sign-in">
      <h4>
        <Icon name="lock" size={15} /> Sign-in
        <span className="own-links">
          {!typing && data && (
            <button type="button" className="up-source" onClick={() => setTyping(true)}>
              {has ? 'Change password' : 'Add password'}
            </button>
          )}
          {!why && (
            <button type="button" className="up-source" disabled={busy} onClick={add}>
              {busy ? 'Waiting for passkey…' : 'Add passkey'}
            </button>
          )}
        </span>
      </h4>
      <ul>
        {list.map(({ id, type, name, added, host, here }) => (
          <li key={id}>
            <span className="lit-icon">
              <Icon name={type === 'passkey' ? 'finger' : 'key'} size={15} />
            </span>
            <span className="acc-key">
              <b className="cut">{name}</b>
              <span className="cut">
                {type === 'password' ? 'Changed' : 'Added'} {onDay(added, format)}
                {!here && host ? `, only for ${host}` : ''}
              </span>
            </span>
            {list.length > 1 && (
              <Sure
                label="Remove"
                sure="Confirm removal"
                run={() => void attempt(() => run('access.forget', { method: id }))}
              />
            )}
          </li>
        ))}
        {busy && (
          <li>
            <span className="lit-icon">
              <Working />
              <Icon name="finger" size={15} />
            </span>
            <span className="acc-key">
              <b className="cut">New passkey</b>
            </span>
          </li>
        )}
      </ul>
      {typing && (
        <Password
          has={has}
          onDone={(saved) => {
            setTyping(false);
            if (saved) void again();
          }}
        />
      )}
      {(fault || why) && (
        <p className={`own-note${fault ? ' bad' : ''}`} role={fault ? 'alert' : undefined}>
          {fault || why}
        </p>
      )}
    </section>
  );
}
