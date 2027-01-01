import type { Tracked, UpdatePolicy } from '@labstead/protocol';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFormat } from '../format';
import { run } from '../live/call';
import { useCall, useDoc, useList, useMay } from '../live/hooks';
import { inside } from '../live/session';
import { pushView } from '../state/ui';
import { Icon } from '../ui/icon';
import { Switch } from '../ui/light';
import { Step } from '../ui/step';
import { Find } from '../ui/tabs';
import { useAsk } from './ask';
import { Head } from './Head';
import { useInView } from './List';
import { Mark } from './Marks';
import { Choose, Rule } from './Rule';

const groups = ['Exceptions', 'Apps', 'Charts', 'System'] as const;
const hows = { auto: 'Automatic', manual: 'Manual', off: 'Off' };
const tracks = { version: 'Version', digest: 'Image digest', channel: 'Release channel' };
const differs = ({ how, pin, pre }: UpdatePolicy) => Boolean(how || pin || pre);
const groupOf = ({ type }: Tracked): (typeof groups)[number] =>
  type === 'app' ? 'Apps' : type === 'chart' ? 'Charts' : 'System';

export function useTracked() {
  const waiting = useList('waiting');
  const policies = useDoc('updates')?.policies;
  const call = useCall('updates.tracked', {}, { every: 60_000 });
  const mark = `${useDoc('updates')?.checked} ${JSON.stringify(policies)} ${waiting.map(({ id, state }) => id + state).join()}`;
  const seen = useRef(mark);
  useEffect(() => {
    if (seen.current === mark) return;
    seen.current = mark;
    void call.again();
  }, [mark, call.again]);
  const list = useMemo(
    () =>
      (call.data ?? [])
        .map((one) => ({ ...one, policy: policies?.[one.id] ?? (policies ? {} : one.policy) }))
        .sort((a, b) => a.target.name.localeCompare(b.target.name, 'en', { numeric: true })),
    [call.data, policies],
  );
  return { ...call, list };
}
export const firstTracked = (list: readonly Tracked[]) =>
  groups.flatMap((group) =>
    list.filter((one) => (group === 'Exceptions' ? differs(one.policy) : groupOf(one) === group)),
  )[0];

export function VersionList({
  list,
  pick,
  onPick,
}: {
  list: readonly Tracked[];
  pick: string | null;
  onPick: (id: string) => void;
}) {
  const [find, setFind] = useState('');
  const box = useInView(pick);
  const words = find.trim().toLowerCase();
  const shown = useMemo(
    () => list.filter(({ target, source }) => `${target.name} ${source}`.toLowerCase().includes(words)),
    [list, words],
  );
  return (
    <div ref={box} className="up-list">
      <div className="up-find">
        <Find label="Search versions" value={find} onValueChange={setFind} note={shown.length} />
      </div>
      {groups.map((group) => {
        const own = shown.filter((one) =>
          group === 'Exceptions' ? differs(one.policy) : groupOf(one) === group && !differs(one.policy),
        );
        if (!own.length) return null;
        return (
          <section key={group}>
            <h3 className="sub">
              {group} <span className="tab">{own.length}</span>
            </h3>
            {own.map((one) => (
              <button
                key={one.id}
                type="button"
                className="up-line"
                aria-current={one.id === pick}
                onClick={() => onPick(one.id)}
              >
                <Mark target={one.target} size={38} />
                <span className="text">
                  <b className="cut">{one.target.name}</b>
                  {one.update && one.available && one.available !== one.installed ? (
                    <Step from={one.installed} to={one.available} />
                  ) : (
                    <span className="cut tab">{one.installed}</span>
                  )}
                </span>
                {one.policy.how ? (
                  <span className="up-when">{hows[one.policy.how]}</span>
                ) : (
                  one.held && (
                    <span role="img" aria-label={one.held} title={one.held} className="need ok">
                      <Icon name="lock" size={15} />
                    </span>
                  )
                )}
              </button>
            ))}
          </section>
        );
      })}
      {!shown.length && <p className="none">{find ? `No results for “${find}”` : 'No versions tracked yet'}</p>}
    </div>
  );
}

const LAST = 'Last check';
const isLimit = (text: string | undefined) => /accepts no requests|too many requests|rate limit/i.test(text ?? '');
const loginPlugin = () =>
  (inside()?.catalog ?? []).find(
    ({ connect }) => connect && 'registry' in connect.fields && 'password' in connect.fields,
  );

export function VersionPane({ one, onOpen }: { one: Tracked; onOpen: () => void }) {
  const format = useFormat();
  const may = useMay('updates');
  const mayLogin = useMay('plugins');
  const { ask, busy, fault } = useAsk();
  const check = () => void ask('check', () => run('updates.check', { id: one.id }));
  const [draft, setDraft] = useState<UpdatePolicy | null>(null);
  useEffect(() => setDraft(null), [one.policy]);
  const policy = draft ?? one.policy;
  const put = (next: UpdatePolicy) => {
    const all: UpdatePolicy = Object.fromEntries(
      Object.entries({ ...policy, ...next }).filter(([, value]) => value !== undefined && value !== false),
    );
    setDraft(all);
    void ask('policy', () => run('updates.policy', { id: one.id, policy: all })).then((good) => good || setDraft(null));
  };
  const major = /^v?(\d+)(?:[.\d]*)/.exec(one.installed)?.[1];
  const current = one.available === one.installed;
  const facts: [string, string][] = [
    ['Installed', one.installed],
    ['Latest', one.available ?? 'Unknown'],
    ['Source', one.source],
    ['Tracking', tracks[one.tracking]],
    ...(one.place ? [[one.place.label, one.place.text] as [string, string]] : []),
    [LAST, one.checkedAt ? format.ago(one.checkedAt) : 'Not checked yet'],
  ];
  const login = isLimit(one.held) && mayLogin ? loginPlugin() : undefined;
  const fixedPin = one.locks.pin !== undefined;
  const fixedPre = one.locks.pre !== undefined;
  return (
    <article className="up-pane">
      <div className="up-scroll">
        <header className="contents">
          <Head
            target={one.target}
            grade="ok"
            under={<span className="cut tab">{one.installed}</span>}
            side={
              one.update ? (
                <button type="button" className="act main up-go" onClick={onOpen}>
                  View update
                </button>
              ) : policy.how === 'off' ? (
                'Not tracked'
              ) : one.held ? (
                'Not checked'
              ) : current ? (
                'Up to date'
              ) : (
                'Waiting for a check'
              )
            }
            note={!one.update && one.installedAt ? `Installed ${format.past(one.installedAt)}` : undefined}
          />
        </header>
        {one.held && (
          <div className="up-held">
            <Icon name={login ? 'hourglass' : 'lock'} size={17} />
            <p>
              {one.held}
              {login && <span>A login raises the number of requests</span>}
            </p>
            {login && (
              <button
                type="button"
                className="act"
                onClick={() => pushView({ name: 'plugin', id: login.id, tab: 'set' })}
              >
                Add login
              </button>
            )}
          </div>
        )}
        <ul className="plug-rights up-own">
          <Choose
            name="Updates"
            off={!may}
            value={policy.how ?? 'rule'}
            options={[
              ['rule', 'Default'],
              ['auto', 'Automatic'],
              ['manual', 'Manual'],
              ['off', 'Off'],
            ]}
            onPick={(how) => put({ how: how === 'rule' ? undefined : (how as 'auto') })}
          />
          <Rule
            name="Pin major version"
            note={one.locks.pin ?? (major ? `Only ${major}.x releases` : undefined)}
            locked={fixedPin}
          >
            <Switch
              checked={Boolean(policy.pin) || (fixedPin && one.type === 'packages')}
              disabled={fixedPin || !may}
              onCheckedChange={(pin) => put({ pin })}
              aria-label="Pin major version"
            />
          </Rule>
          <Rule name="Include pre-releases" note={one.locks.pre} locked={fixedPre}>
            <Switch
              checked={Boolean(policy.pre)}
              disabled={fixedPre || !may}
              onCheckedChange={(pre) => put({ pre })}
              aria-label="Include pre-releases"
            />
          </Rule>
        </ul>
        {fault && (
          <p className="up-why stop" role="alert">
            {fault}
          </p>
        )}
        <dl className="up-info">
          {facts.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd className="cut" title={value}>
                {value}
                {name === LAST && policy.how !== 'off' && (
                  <button type="button" className="up-check" disabled={busy === 'check'} onClick={check}>
                    {busy === 'check' ? 'Checking…' : 'Check now'}
                  </button>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </article>
  );
}
