import { useState } from 'react';
import type { View } from '../state/ui';
import { pushView } from '../state/ui';
import { Icon } from '../ui/icon';
import { ItemMark } from '../ui/mark';
import { Find } from '../ui/tabs';
import { FallColumns } from '../widgets/machines/falling';
import type { App } from '../widgets/machines/lib';
import { useFailover, verdictOf } from '../widgets/machines/use-failover';
import { Frame } from './Sheet';

const MANY = 12;
const leads = (role: string | undefined) => /^control.?plane/i.test(role ?? '');
const Fate = ({ title, apps }: { title: string; apps: App[] }) => (
  <section>
    <h3 className="sub">{title}</h3>
    <ul className="fate">
      {apps.map((app) => (
        <li key={app.id}>
          <button type="button" className="fate-app" onClick={() => pushView({ name: 'app', id: app.id })}>
            <ItemMark item={app} size={30} calm /> <span className="cut">{app.name}</span>
          </button>
        </li>
      ))}
      {!apps.length && <li className="quiet">None</li>}
    </ul>
  </section>
);
export default function Failover({ id }: View) {
  const [pick, setPick] = useState<string | null>(id ?? null);
  const [kept, setKept] = useState<string | null>(id ?? null);
  const [find, setFind] = useState('');
  const failing = useFailover();
  const { machines, possible, tolerates, state } = failing;
  const at = machines.some((machine) => machine.id === pick) ? pick : null;
  if (!possible)
    return (
      <Frame loading={state === 'loading'} lead={<Icon name="server" size={18} />} title="Failover">
        <p className="none">{state === 'loading' ? 'Loading…' : 'Apps only move to another machine in a cluster'}</p>
      </Frame>
    );
  const words = find.trim().toLowerCase();
  const shown = machines.filter((machine) => machine.name.toLowerCase().includes(words));
  const [title, note] = verdictOf(failing, at);
  const fall = at ? failing.fall(at) : undefined;
  const falls = machines.map((machine) => ({ machine, highest: failing.fall(machine.id).highest }));
  const worst = falls.reduce((high, one) => (one.highest > high.highest ? one : high));
  const leaders = machines.filter((machine) => leads(machine.role)).length;
  const facts: [string, string][] = [
    ['Two machines at once', tolerates > 1 ? 'Tolerated' : 'Not tolerated'],
    ['Highest memory afterwards', `${Math.round(worst.highest)}%, without ${worst.machine.name}`],
    ...(leaders
      ? [
          [
            'Control plane',
            `${leaders} ${leaders === 1 ? 'machine' : 'machines'}, ${Math.floor((leaders - 1) / 2)} can fail`,
          ] as [string, string],
        ]
      : []),
  ];
  return (
    <Frame
      lead={<Icon name="server" size={18} />}
      title="Failover"
      bar={machines.length > MANY && <Find label="Search machines" value={find} onValueChange={setFind} />}
    >
      <div className="verdict open">
        <p>
          <b>{title}</b>
          <span>{note}</span>
        </p>
      </div>
      {shown.length > 0 ? (
        <FallColumns
          failing={failing}
          machines={shown}
          pick={at}
          onPick={setPick}
          kept={kept}
          onKeep={setKept}
          size={40}
        />
      ) : (
        <p className="none">No results for “{find}”</p>
      )}
      <div className="fates-room">
        {fall ? (
          <div className="split fates">
            {fall.lost.length > 0 && <Fate title="Offline" apps={fall.lost} />}
            <Fate title="Restarted on other machines" apps={fall.restarts} />
            <Fate title="Unaffected" apps={fall.stays} />
          </div>
        ) : (
          <dl className="facts">
            {facts.map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </Frame>
  );
}
