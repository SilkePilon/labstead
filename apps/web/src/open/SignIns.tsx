import { useState } from 'react';
import { Bars } from '../dither/charts';
import { HOUR, useFormat, useMinute } from '../format';
import { pushView } from '../state/ui';
import { Chip, Task, Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { Logo } from '../ui/logo';
import { type SignInService, signInStacks, useSignIns } from '../widgets/network/use-sign-ins';
import { Frame } from './Sheet';

const MOST = 10;
const words: Record<SignInService['state'], string> = {
  down: 'Down',
  degraded: 'Degraded',
  running: 'Running',
  stopped: 'Stopped',
};

function Service({ one }: { one: SignInService }) {
  const format = useFormat();
  const { id, name, logo, state, problem, users, apps, version } = one;
  const note = [
    users !== undefined && format.plural(users, 'user'),
    apps !== undefined && format.plural(apps, 'app'),
    version,
  ];
  return (
    <Task
      lead={logo ? <Logo name={logo} label={name} size={22} /> : <Chip icon="finger" />}
      title={name}
      tone={state === 'down' ? 'bad' : state === 'degraded' ? 'warn' : undefined}
      note={problem ?? note.filter(Boolean).join(', ')}
      side={state === 'down' ? <span className="bad">{words.down}</span> : words[state]}
      go={() => pushView({ name: 'signIn', id })}
    />
  );
}

function Failed({ list }: { list: SignInService[] }) {
  const format = useFormat();
  const rows = list
    .flatMap(({ id, failed = [] }) =>
      failed.map((one) => ({ ...one, key: `${id} ${one.at} ${one.user} ${one.address}` })),
    )
    .sort((a, b) => b.at - a.at)
    .slice(0, MOST);
  if (!rows.length) return null;
  return (
    <section>
      <h3 className="sub">Last failed</h3>
      <ul className="domains tab">
        {rows.map(({ key, at, user, address }) => (
          <li key={key}>
            <span className="cut" title={user}>
              {user ?? 'Unknown'}
            </span>
            <span className="cut">{address}</span>
            <b>{format.ago(at)}</b>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Unsafe({ list }: { list: SignInService[] }) {
  const names = list.flatMap(({ id, unsafeUsers = [] }) => unsafeUsers.map((user) => ({ key: `${id} ${user}`, user })));
  if (!names.length) return null;
  return (
    <section>
      <h3 className="sub">Without 2FA</h3>
      <ul className="domains tab">
        {names.map(({ key, user }) => (
          <li key={key}>
            <span className="cut" title={user}>
              {user}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function SignIns() {
  const format = useFormat();
  useMinute();
  const now = useSignIns();
  const [hover, setHover] = useState<number | null>(null);
  const { list, state, sources, hours, from, isCounted, users, unsafe, apps } = now;
  const hour = hover === null ? undefined : hours[hover];
  const shown = hour ?? now;
  const facts: [string, number | undefined][] = [
    ['Failed', isCounted ? shown.failures : undefined],
    ['Users', users],
    ['Without 2FA', unsafe],
    ['Apps', apps],
  ];
  const { only } = sources;
  return (
    <Frame
      loading={now.loading}
      lead={only?.logo ? <Logo name={only.logo} label={only.name} size={22} /> : <Icon name="finger" size={18} />}
      title="Sign-ins"
      note={list.length > 1 ? format.plural(list.length, 'service') : only?.name}
    >
      {isCounted && (
        <>
          <div className="figure">
            <p className="big tab">
              {format.count(shown.signIns)}
              <small>sign-ins</small>
            </p>
            <p className="figure-line">
              {hour
                ? `Between ${format.clock(from + hover! * HOUR)} and ${format.clock(from + (hover! + 1) * HOUR)}`
                : 'Last 24 hours'}
            </p>
          </div>
          <Bars className="chart low" stacks={signInStacks(hours)} hover={hover} onHover={setHover} />
        </>
      )}
      {list.length > 0 && (
        <dl className="facts">
          {facts
            .filter(([, value]) => value !== undefined)
            .map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{format.count(value!)}</dd>
              </div>
            ))}
        </dl>
      )}
      <Tasks open>
        {list.map((one) => (
          <Service key={one.id} one={one} />
        ))}
      </Tasks>
      <div className="halves">
        <Failed list={list} />
        <Unsafe list={list} />
      </div>
      {!list.length && state !== 'loading' && <p className="none">No sign-in service found</p>}
    </Frame>
  );
}
