import type { CallInput, StoreField } from '@labstead/protocol';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Button } from '../components/arc/button/button';
import { Working } from '../dither/busy';
import { useFormat } from '../format';
import { fileDiff } from '../lib/diff';
import { useWork } from '../live/action';
import { run } from '../live/call';
import { useCall, useItem, useMay } from '../live/hooks';
import { Frame } from '../open/Sheet';
import { Locked } from '../settings/Locked';
import { popView, pushView, type View } from '../state/ui';
import { Files } from '../ui/code';
import { Icon } from '../ui/icon';
import { Switch } from '../ui/light';
import { AppMark, Logo } from '../ui/logo';
import { Field, Find, Tabs } from '../ui/tabs';
import { Log } from '../updates/Log';

const ALL = 'all';
const MIB = 1024 ** 2;

export default function Store({ id }: View) {
  if (!useMay('install'))
    return (
      <Frame lead={<Icon name="package" size={18} />} title="Install app">
        <Locked>Installing needs the permission “Install apps”.</Locked>
      </Frame>
    );
  return id ? <StoreApp id={id} /> : <StoreList />;
}

function StoreList() {
  const { data: apps = [], state, fault, again } = useCall('store.apps', {}, { fresh: 60_000 });
  const [find, setFind] = useState('');
  const [only, setOnly] = useState(ALL);
  const words = find.trim().toLowerCase();
  const groups = useMemo(() => [...new Set(apps.map((app) => app.group))].sort(), [apps]);
  const list = useMemo(
    () =>
      apps
        .filter(
          (app) =>
            (only === ALL || app.group === only) &&
            `${app.name} ${app.what} ${app.group}`.toLowerCase().includes(words),
        )
        .sort((a, b) => Number(Boolean(a.installed)) - Number(Boolean(b.installed)) || a.name.localeCompare(b.name)),
    [apps, only, words],
  );
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="package" size={18} />}
      title="Install app"
      bar={
        <>
          {groups.length > 1 && (
            <Tabs
              label="Group"
              options={[{ value: ALL, label: 'All' }, ...groups.map((group) => ({ value: group, label: group }))]}
              value={only}
              onValueChange={setOnly}
            />
          )}
          <Find
            label={apps.length ? `Search ${apps.length} apps` : 'Search apps'}
            value={find}
            onValueChange={setFind}
          />
        </>
      }
    >
      <ul className="store long">
        {list.map((app) => (
          <li key={app.id}>
            <AppMark name={app.logo} label={app.name} size={42} />
            <span className="text">
              <b className="cut">{app.name}</b>
              <span className="cut">{app.what}</span>
            </span>
            {app.installed ? (
              <Button size="sm" variant="ghost" onClick={() => pushView({ name: 'app', id: app.installed! })}>
                Installed
              </Button>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                aria-label={`Install ${app.name}`}
                onClick={() => pushView({ name: 'store', id: app.id })}
              >
                Install
              </Button>
            )}
          </li>
        ))}
      </ul>
      {!list.length && (
        <div className="none logs-fault">
          <p>
            {state === 'loading'
              ? 'Loading apps…'
              : (fault ?? (words ? `No results for “${find.trim()}”` : 'No apps available'))}
          </p>
          {fault && (
            <Button size="sm" variant="secondary" onClick={() => void again()}>
              Retry
            </Button>
          )}
        </div>
      )}
    </Frame>
  );
}

const first = (field: StoreField) =>
  field.default ?? (field.type === 'flag' ? 'false' : field.type === 'choice' ? (field.choices?.[0] ?? '') : '');
const PORT = /^\d{1,5}$/;
const faultOfField = (field: StoreField, value: string): string | undefined => {
  if (!value.trim()) return field.optional ? undefined : 'Required';
  if (field.type === 'port' && !(PORT.test(value) && Number(value) > 0 && Number(value) < 65_536))
    return 'Use a number from 1 to 65535';
  if (field.type === 'folder' && !value.startsWith('/')) return 'Start with /';
  return undefined;
};
function StoreInput({
  field,
  value,
  onChange,
}: {
  field: StoreField;
  value: string;
  onChange: (value: string) => void;
}) {
  if (field.type === 'flag')
    return (
      <Switch checked={value === 'true'} onCheckedChange={(on) => onChange(String(on))} aria-label={field.label} />
    );
  if (field.type === 'choice')
    return (
      <Tabs
        size="sm"
        label={field.label}
        options={(field.choices ?? []).map((choice) => ({ value: choice, label: choice }))}
        value={value}
        onValueChange={onChange}
      />
    );
  return (
    <Field
      label={field.optional ? 'Optional' : field.label}
      type={field.type === 'secret' ? 'password' : 'text'}
      value={value}
      onValueChange={onChange}
    />
  );
}
const Line = ({ name, note, bad, children }: { name: string; note?: string; bad?: boolean; children: ReactNode }) => (
  <li className="store-field">
    <span className="text">
      <b>{name}</b>
      {note && <span className={bad ? 'bad' : undefined}>{note}</span>}
    </span>
    <span className="store-input">{children}</span>
  </li>
);

const PAUSE = 500;
function useSettled<T>(value: T): T {
  const [settled, setSettled] = useState(value);
  const key = JSON.stringify(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), PAUSE);
    return () => clearTimeout(timer);
  }, [key]);
  return settled;
}

function StoreApp({ id }: { id: string }) {
  const format = useFormat();
  const { data, state, fault, again } = useCall('store.app', { id }, { fresh: 60_000 });
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [picked, setPicked] = useState('');
  const fields = data?.fields ?? [];
  const target = data?.targets.find((one) => one.id === picked) ?? data?.targets[0];
  const values = Object.fromEntries(fields.map((field) => [field.id, typed[field.id] ?? first(field)]));
  const complete = Boolean(target) && fields.every((field) => !faultOfField(field, values[field.id]!));
  const input: CallInput<'store.plan'> | null = complete ? { id, target: target!.id, values } : null;
  const settled = useSettled(input);
  const plan = useCall('store.plan', settled, { fresh: 20_000 });
  const fresh = JSON.stringify(settled) === JSON.stringify(input);
  const work = useWork(`install ${id}`, () => run('store.install', input!));
  const installed = useItem('app', data?.app.installed).item;
  const done = work.phase === 'done' || Boolean(installed);
  const busy = work.phase === 'asking' || work.phase === 'busy' || work.phase === 'approval';
  useEffect(() => {
    if (work.phase === 'done') void again();
  }, [work.phase]);
  if (!data)
    return (
      <Frame loading={state === 'loading'} lead={<Icon name="package" size={18} />} title="Install app">
        <p className="none">{state === 'loading' ? 'Loading…' : (fault ?? 'App not found')}</p>
      </Frame>
    );
  const { app, targets } = data;
  const files = (plan.data?.files ?? []).map((file) => fileDiff(file));
  const warnings = plan.data?.warnings ?? [];
  return (
    <Frame
      lead={<AppMark name={app.logo} label={app.name} size={42} />}
      title={app.name}
      note={app.what}
      actions={
        /^https?:\/\//.test(app.link) && (
          <Button size="sm" variant="secondary" onClick={() => window.open(app.link, '_blank', 'noopener')}>
            <Icon name="out" /> Website
          </Button>
        )
      }
      foot={
        <>
          <span className="pend-note" data-state={busy ? 'busy' : undefined}>
            {busy && (
              <span className="app-card" style={{ width: 26 }}>
                <Working />
              </span>
            )}
            <span className={work.phase === 'failed' || plan.fault ? 'pend-fault' : 'cut'}>
              {busy
                ? work.phase === 'approval'
                  ? 'Pending approval'
                  : (work.text ?? 'Installing…')
                : work.phase === 'failed'
                  ? work.fault
                  : done
                    ? 'Installed'
                    : (plan.fault ?? `Needs about ${format.memory(app.memory * MIB)} of memory`)}
            </span>
          </span>
          {done ? (
            <button
              type="button"
              className="act main"
              onClick={() => (installed ? pushView({ name: 'app', id: installed.id }) : popView())}
            >
              {installed ? 'Open app' : 'Done'}
            </button>
          ) : (
            <button
              type="button"
              className="act main"
              disabled={busy || !input || !fresh || !plan.data}
              onClick={work.run}
            >
              {work.phase === 'failed' ? 'Retry' : 'Install'}
            </button>
          )}
        </>
      }
    >
      <div inert={busy || done} className="store-form">
        {targets.length > 1 && (
          <>
            <h3 className="sub">Install on</h3>
            <div className="store-targets" role="radiogroup" aria-label="Install on">
              {targets.map((one) => (
                <button
                  key={one.id}
                  type="button"
                  role="radio"
                  className="pill"
                  aria-checked={one.id === target?.id}
                  onClick={() => setPicked(one.id)}
                >
                  {one.logo ? <Logo name={one.logo} label={one.name} size={18} /> : <Icon name="server" size={16} />}{' '}
                  {one.name}
                </button>
              ))}
            </div>
          </>
        )}
        {!targets.length && (
          <div className="notice">
            <Icon name="alert" size={18} />
            <p>No connected plugin can install apps</p>
          </div>
        )}
        {fields.length > 0 && (
          <>
            <h3 className="sub">Settings</h3>
            <ul className="store-fields">
              {fields.map((field) => {
                const wrong = touched[field.id] ? faultOfField(field, values[field.id]!) : undefined;
                return (
                  <Line key={field.id} name={field.label} note={wrong ?? field.note} bad={Boolean(wrong)}>
                    <StoreInput
                      field={field}
                      value={values[field.id]!}
                      onChange={(value) => {
                        setTyped((now) => ({ ...now, [field.id]: value }));
                        setTouched((now) => ({ ...now, [field.id]: true }));
                      }}
                    />
                  </Line>
                );
              })}
            </ul>
          </>
        )}
      </div>
      <Log task={work.task} why={work.phase === 'failed' ? (work.fault ?? true) : undefined} />
      {warnings.map((text) => (
        <div key={text} className="notice">
          <Icon name="alert" size={18} />
          <p>{text}</p>
        </div>
      ))}
      {files.length > 0 && (
        <>
          <h3 className="sub">Files</h3>
          <Files files={files} open={files.length === 1} />
        </>
      )}
    </Frame>
  );
}
