import type { CallInput, Names as Own } from '@labstead/protocol';
import { type ReactNode, useEffect, useState } from 'react';
import { faultOf, run } from '../live/call';
import { useItems, useList, useMay } from '../live/hooks';
import { Act } from '../ui/act';
import { AppMark, MachineMark } from '../ui/logo';
import { Field } from '../ui/tabs';
import { Locked } from './Locked';
import { Logos, WEBSITE } from './Logos';
import { useTyped } from './save';

interface Entry {
  key: string;
  kind: string;
  id: string;
  name: string;
  logo?: string;
  hidden?: boolean;
  mark: (size: number) => ReactNode;
}
const keyOf = (kind: string, id: string) => `${kind}/${id}`;
const partsOf = (key: string): [kind: string, id: string] => {
  const at = key.indexOf('/');
  return [key.slice(0, at), key.slice(at + 1)];
};
const MOST_NAME = 60;
const isNamed = (own: Own | undefined) => Boolean(own?.name || own?.logo);

function Pane({ entry, own, hidden }: { entry: Entry; own?: Own; hidden: boolean }) {
  const { kind, id, name, logo } = entry;
  const named = isNamed(own);
  const [fault, setFault] = useState('');
  const change = (next: Omit<CallInput<'items.name'>, 'kind' | 'id'>) =>
    run('items.name', { kind, id, ...next }).then(
      () => setFault(''),
      (error) => setFault(faultOf(error)),
    );
  const field = useTyped(name, (text) => text.trim() !== name && change({ name: text.trim() || null }));
  if (hidden)
    return (
      <div className="names-pane">
        <div className="names-head">
          {entry.mark(54)}
          <b className="names-title cut">{name}</b>
          <Act id={`show-${entry.key}`} label="Show" start={() => run('items.hide', { kind, id, hidden: false })} />
        </div>
        <p className="names-note">Hidden</p>
      </div>
    );
  return (
    <div className="names-pane">
      <div className="names-head">
        {entry.mark(54)}
        <Field label="Name" value={field.text} onValueChange={(text) => field.type(text.slice(0, MOST_NAME))} />
        {named && <Act id={`reset-${entry.key}`} label="Reset" start={() => change({ name: null, logo: null })} />}
        <Act id={`hide-${entry.key}`} label="Hide" start={() => run('items.hide', { kind, id, hidden: true })} />
      </div>
      {fault && (
        <p className="names-note bad" role="alert">
          {fault}
        </p>
      )}
      {kind !== 'machine' && (
        <Logos kind={kind} id={id} logo={logo} chosen={own?.logo} onPick={(next) => void change({ logo: next })} />
      )}
    </div>
  );
}

export function Names() {
  const may = useMay('change');
  const names = useList('names');
  const machines = useItems('machine');
  const apps = useItems('app');
  const [pick, setPick] = useState<string | null>(null);
  const own = new Map(names.map((one) => [one.id, one]));
  const byName = (a: Entry, b: Entry) => a.name.localeCompare(b.name);
  const shown: Record<'Machines' | 'Apps' | 'Hidden', Entry[]> = {
    Machines: machines.items
      .map((machine) => ({
        key: keyOf('machine', machine.id),
        kind: 'machine',
        id: machine.id,
        name: machine.name,
        mark: (size: number) => <MachineMark machine={machine} size={size} />,
      }))
      .sort(byName),
    Apps: apps.items
      .map((app) => ({
        key: keyOf('app', app.id),
        kind: 'app',
        id: app.id,
        name: app.name,
        logo: app.logo,
        mark: (size: number) => <AppMark name={app.logo} label={app.name} size={size} />,
      }))
      .sort(byName),
    Hidden: names
      .filter(({ hidden }) => hidden)
      .map((one) => {
        const [kind, id] = partsOf(one.id);
        const name = one.name ?? id;
        const own = one.logo === WEBSITE ? undefined : one.logo;
        const logo = own ?? apps.items.find((app) => kind === 'app' && app.id === id)?.logo;
        return {
          key: one.id,
          kind,
          id,
          name,
          mark: (size: number) => <AppMark name={logo ?? (kind === 'app' ? id : null)} label={name} size={size} />,
        };
      })
      .sort(byName),
  };
  const hiddenKeys = new Set(shown.Hidden.map(({ key }) => key));
  const all = [...shown.Apps, ...shown.Machines, ...shown.Hidden].filter(
    (entry, i, list) => list.findLastIndex(({ key }) => key === entry.key) === i,
  );
  const chosen = all.find(({ key }) => key === pick) ?? all[0];
  useEffect(() => {
    if (chosen && chosen.key !== pick) setPick(chosen.key);
  }, [chosen?.key]);
  if (!may) return <Locked>Names need the permission “Change apps”.</Locked>;
  if (!chosen) return <p className="none">{apps.state === 'loading' ? '' : 'No apps or machines found'}</p>;
  return (
    <div className="names">
      <div className="names-list">
        {Object.entries(shown).map(([title, list]) => {
          const rows = title === 'Hidden' ? list : list.filter(({ key }) => !hiddenKeys.has(key));
          if (!rows.length) return null;
          return (
            <section key={title}>
              <h3>{title}</h3>
              <ul>
                {rows.map((entry) => (
                  <li key={entry.key}>
                    <button type="button" aria-pressed={entry.key === chosen.key} onClick={() => setPick(entry.key)}>
                      {entry.mark(32)}
                      <b className="cut">{entry.name}</b>
                      {isNamed(own.get(entry.key)) && entry.name.toLowerCase() !== entry.id && (
                        <span className="cut">{entry.id}</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      <Pane key={chosen.key} entry={chosen} own={own.get(chosen.key)} hidden={hiddenKeys.has(chosen.key)} />
    </div>
  );
}
