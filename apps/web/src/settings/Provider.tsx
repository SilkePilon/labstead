import type { SignInProvider } from '@labstead/protocol';
import { useEffect, useState } from 'react';
import { CallFault, faultOf, run } from '../live/call';
import { useCall, useMe } from '../live/hooks';
import { useInside } from '../live/session';
import { Act } from '../ui/act';
import { Copy } from '../ui/copy';
import { Switch } from '../ui/light';
import { Choose, Rule } from '../ui/rule';
import { Field } from '../ui/tabs';
import { Locked } from './Locked';

type Level = 'none' | 'guest' | 'member' | 'admin';
interface Draft {
  name: string;
  issuer: string;
  client: string;
  secret: string;
  on: boolean;
  level: Level;
  passwords: boolean;
}
const empty: Draft = { name: '', issuer: '', client: '', secret: '', on: true, level: 'none', passwords: true };
const draftOf = (now: SignInProvider | null): Draft =>
  now
    ? {
        name: now.name,
        issuer: now.issuer,
        client: now.client,
        secret: '',
        on: now.on,
        level: (now.level as Level) ?? 'none',
        passwords: now.passwords,
      }
    : empty;
const levels: [Level, string][] = [
  ['none', 'None'],
  ['guest', 'Guest'],
  ['member', 'Member'],
  ['admin', 'Admin'],
];

function Form({ now, redirect, again }: { now: SignInProvider | null; redirect: string; again: () => Promise<void> }) {
  const [draft, setDraft] = useState(() => draftOf(now));
  const [fault, setFault] = useState<{ text: string; fields: Record<string, string> }>({ text: '', fields: {} });
  const put = (next: Partial<Draft>) => setDraft((old) => ({ ...old, ...next }));
  useEffect(() => setDraft(draftOf(now)), [now]);
  const { name, issuer, client, secret } = draft;
  const ready = Boolean(name.trim() && issuer.trim() && client.trim() && (secret || now?.filled));
  const changed = JSON.stringify(draft) !== JSON.stringify(draftOf(now));
  const send = async (input: Parameters<typeof run<'access.setProvider'>>[1]) => {
    setFault({ text: '', fields: {} });
    try {
      await run('access.setProvider', input);
      await again();
    } catch (error) {
      setFault({ text: faultOf(error), fields: error instanceof CallFault ? error.fields : {} });
      throw error;
    }
  };
  const save = () =>
    send({
      name: name.trim(),
      issuer: issuer.trim(),
      client: client.trim(),
      ...(secret && { secret }),
      on: draft.on,
      level: draft.level === 'none' ? null : draft.level,
      passwords: draft.passwords,
    });
  const field = (key: 'name' | 'issuer' | 'client' | 'secret', label: string, type?: 'password') => (
    <div className="login-field" data-bad={fault.fields[key] ? '' : undefined}>
      <Field label={label} value={draft[key]} type={type} onValueChange={(value) => put({ [key]: value })} />
    </div>
  );
  return (
    <>
      <div className="login-fields">
        {field('name', 'Name, such as Pocket ID')}
        {field('issuer', 'Issuer address')}
        {field('client', 'Client ID')}
        {field('secret', now?.filled ? 'Client secret (saved)' : 'Client secret', 'password')}
      </div>
      <div className="login-copy">
        <span className="text">
          <b>Callback address</b>
          <span className="cut">{redirect}</span>
        </span>
        <Copy label="Copy address" text={redirect} />
      </div>
      <ul className="plug-rights">
        <Rule name="Button on the sign-in page">
          <Switch checked={draft.on} onCheckedChange={(on) => put({ on })} aria-label="Button on the sign-in page" />
        </Rule>
        <Choose name="New users" value={draft.level} options={levels} onPick={(level) => put({ level })} />
        <Rule name="Passwords" note={draft.passwords ? undefined : 'Owner only'}>
          <Switch
            checked={draft.passwords}
            onCheckedChange={(passwords) => put({ passwords })}
            aria-label="Passwords"
          />
        </Rule>
      </ul>
      {fault.text && (
        <p className="login-fault" role="alert">
          {fault.text}
        </p>
      )}
      <div className="login-acts">
        <span inert={!ready || !changed} data-off={!ready || !changed || undefined}>
          <Act main id="provider-save" label="Save provider" done="Saved" start={save} />
        </span>
        {now && <Act sure id="provider-remove" label="Remove provider" done="Removed" start={() => send(null)} />}
      </div>
    </>
  );
}

export function Provider() {
  const owner = useMe()?.level === 'owner';
  const base = useInside((boot) => boot.base, '');
  const { data, state, again, fault } = useCall('access.provider', owner ? {} : null, { fresh: 0 });
  const redirect = data?.redirect ?? `${location.origin}${base}/api/auth/callback/oidc`;
  return (
    <section className="login-provider">
      <h4>Sign-in provider</h4>
      {!owner ? (
        <Locked>Only the owner can set up a sign-in provider.</Locked>
      ) : state === 'loading' ? null : fault ? (
        <Locked>{fault}</Locked>
      ) : (
        <Form now={data ?? null} redirect={redirect} again={again} />
      )}
    </section>
  );
}
