import type { Found, OtherUpdater } from '@labstead/protocol';
import { useEffect, useRef } from 'react';
import { run } from '../live/call';
import { useCall, useDoc, useList, useMay } from '../live/hooks';
import { KeyCard } from '../plugins/KeyCard';
import { useTargets } from '../plugins/target';
import { useFound } from '../plugins/use-plugins';
import { plural } from '../plugins/words';
import { Chip } from '../ui/act';
import { Icon, type IconName, isIcon } from '../ui/icon';
import { Light, useGlow } from '../ui/light';
import { AppMark } from '../ui/logo';
import { Tabs } from '../ui/tabs';
import { turnRadio } from './Choose';
import { Tile } from './Tile';
import { beforeNext, trip } from './trip';

const low = (u: number, v: number) => 0.1 + 0.58 * v * v * (0.7 + 0.3 * Math.cos((u - 0.5) * 3));
const near = (step: string) => ['credentials', 'updates', 'assistant'].includes(step);
export function useUpdaters() {
  const isNear = trip.use(({ step }) => near(step));
  const call = useCall('updates.others', isNear ? {} : null);
  const manager = useDoc('updates')?.manager;
  const asked = useRef(manager);
  useEffect(() => {
    if (!isNear || asked.current === manager) return;
    asked.current = manager;
    void call.again();
  }, [isNear, manager]);
  return call;
}
function useClosedGit() {
  const links = useList('connections');
  const isOpen = (id: string) => links.some(({ plugin, state }) => plugin === id && state === 'connected');
  return useFound()
    .filter(({ apps, plugin }) => apps && !isOpen(plugin))
    .toSorted((a, b) => (b.apps ?? 0) - (a.apps ?? 0));
}
export function useGitFirst() {
  const git = useClosedGit();
  return trip.use((now) => now.withoutGit) ? [] : git;
}
const appsIn = (list: readonly Found[]) => list.reduce((total, { apps = 0 }) => total + apps, 0);
const activeOf = (others: readonly OtherUpdater[] | undefined) => others?.find(({ active }) => active);

export const choiceOf = (picked: 'site' | 'other' | null, other: OtherUpdater | undefined) =>
  picked ?? (other ? 'other' : 'site');

const builtIn: [IconName, string][] = [
  ['check', 'Checks before and after'],
  ['undo', 'Rollback when an update fails'],
  ['server', 'Apps, charts and machines'],
];
const byHand: [IconName, string][] = [
  ['bell', 'New versions are listed'],
  ['user', 'Every update needs a click'],
];
function Keeper({
  on,
  name,
  note,
  logo,
  icon,
  points,
  onPick,
}: {
  on: boolean;
  name: string;
  note?: string;
  logo?: string;
  icon?: IconName;
  points: [IconName, string][];
  onPick: () => void;
}) {
  const look = useGlow(low);
  return (
    <button type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} className="keeper" onClick={onPick}>
      <Light on={on} look={look} />
      <span className="keeper-body">
        <span className="keeper-head">
          {icon ? <Chip icon={icon} size={46} /> : <AppMark name={logo} label={name} size={46} />}
          <span className="text">
            <b>{name}</b>
            {note && <span>{note}</span>}
          </span>
        </span>
        <span className="keeper-points">
          {points.map(([point, text]) => (
            <span key={text}>
              <Icon name={point} size={15} /> <span className="cut">{text}</span>
            </span>
          ))}
        </span>
      </span>
    </button>
  );
}

const ways = [
  { value: 'auto', label: 'Automatic' },
  { value: 'manual', label: 'Manual' },
];
export const gitName = (list: readonly Found[]) => (list.length === 1 ? list[0]!.name : 'Git');
function Git({ list }: { list: readonly Found[] }) {
  const targets = useTargets();
  return (
    <>
      <ul className="keys">
        {list.map(({ id }, i) => {
          const target = targets.find(({ found }) => found?.id === id);
          return target && <KeyCard key={id} target={target} index={i} />;
        })}
      </ul>
      <button type="button" className="setup-quiet" onClick={() => trip.set({ withoutGit: true })}>
        Continue without {gitName(list)}
      </button>
    </>
  );
}

export function Updates() {
  const git = useGitFirst();
  const { state } = useUpdaters();
  const asking = trip.use((now) => now.asking);
  if (git.length) return <Git list={git} />;
  if (asking || state === 'loading')
    return (
      <div className="scan-one">
        <div className="scan-card">
          <Tile size={104} busy soft />
        </div>
      </div>
    );
  return <Choice />;
}

function Choice() {
  const { data: others } = useUpdaters();
  const doc = useDoc('updates');
  const closed = useClosedGit();
  const small = trip.use((now) => now.small);
  const major = trip.use((now) => now.major);
  const other = activeOf(others);
  const may = useMay('updates');
  const picked = trip.use((now) => now.updates);
  const site = may && choiceOf(picked, other) === 'site';
  useEffect(
    () =>
      beforeNext('updates', async () => {
        if (!may) return;
        const now = trip.get();
        const before = activeOf(others);
        if (choiceOf(now.updates, before) === 'site') {
          if (before) await run('updates.take', { from: before.id });
          await run('updates.rules', { small: now.small, major: now.major });
        } else if (!before) await run('updates.rules', { small: 'manual', major: 'manual' });
      }),
    [others, doc, may],
  );
  const pick = (updates: 'site' | 'other') => trip.set({ updates, fault: '' });
  return (
    <div className="keeper-step">
      <div className="keepers" role="radiogroup" aria-label="Update service" onKeyDown={turnRadio}>
        {other ? (
          <Keeper
            on={!site}
            name={other.name}
            note={site ? 'Turns off' : 'Stays on'}
            logo={other.logo}
            points={other.facts.slice(0, 3).map(({ icon, text }) => [isIcon(icon) ? icon : 'note', text])}
            onPick={() => pick('other')}
          />
        ) : (
          <Keeper on={!site} name="Manual updates" icon="user" points={byHand} onPick={() => pick('other')} />
        )}
        <Keeper
          on={site}
          name="Built-in updates"
          note={may ? undefined : 'Read-only mode'}
          icon="update"
          points={
            closed.length
              ? [...builtIn.slice(0, 2), ['branch', `${plural(appsIn(closed), 'app')} need ${gitName(closed)}`]]
              : builtIn
          }
          onPick={() => may && pick('site')}
        />
      </div>
      <div className="card keeper-rules" inert={!site} data-off={!site || undefined}>
        {(['small', 'major'] as const).map((size) => (
          <div key={size}>
            <span className="text">
              <b>{size === 'small' ? 'Small releases' : 'Major releases'}</b>
              <span>{size === 'small' ? 'Patch and minor' : 'May need changes'}</span>
            </span>
            <Tabs
              size="sm"
              label={size === 'small' ? 'Small releases' : 'Major releases'}
              options={ways}
              value={size === 'small' ? small : major}
              onValueChange={(value) => trip.set({ [size]: value as 'auto' | 'manual', fault: '' })}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
