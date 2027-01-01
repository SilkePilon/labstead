import type { Waiting } from '@labstead/protocol';
import { type ReactNode, useEffect, useState } from 'react';
import { DAY, HOUR, useFormat } from '../format';
import { run } from '../live/call';
import { useCall, useItem, useMay, useSettings } from '../live/hooks';
import { serverNow } from '../live/time';
import { useFound } from '../plugins/use-plugins';
import { pushView } from '../state/ui';
import { Act } from '../ui/act';
import { Tide } from '../ui/flow';
import { Icon } from '../ui/icon';
import { Flick } from '../ui/light';
import { PromptButton } from '../ui/prompt';
import { useAsk } from './ask';
import { groupOf, nightOf, type Plan } from './plan';
import { isQueued, stageOf } from './stage';
import { OwnTime, Times, type When } from './Times';
import { roughly } from './words';

const SURE = 12_000;
function useSure(key: string) {
  const [sure, set] = useState<string | null>(null);
  useEffect(() => set(null), [key]);
  useEffect(() => {
    if (!sure) return;
    const timer = setTimeout(() => set(null), SURE);
    return () => clearTimeout(timer);
  }, [sure]);
  return { sure, set };
}

function GitFirst() {
  const git = useFound().find(({ where, apps, state }) => where === 'git' && apps && state === 'new');
  const label = `Connect ${git?.name ?? 'Git'}`;
  const open = () => pushView(git ? { name: 'plugin', id: git.plugin, tab: 'set' } : { name: 'plugins' });
  return (
    <button type="button" className="act main" onClick={open}>
      {label}
    </button>
  );
}

function Prompt({ id, main }: { id: string; main?: boolean }) {
  const { data, state } = useCall('updates.prompt', { id });
  if (!data) return state === 'loading' ? null : undefined;
  return <PromptButton text={data.text} main={main} />;
}

export function Foot({
  one,
  plan,
  quiet,
  cheer,
  onPick,
}: {
  one: Waiting;
  plan: Plan;
  quiet?: number;
  cheer: boolean;
  onPick: (id: string) => void;
}) {
  const format = useFormat();
  const may = useMay('updates');
  const mayChange = useMay('change');
  const mayLink = useMay('plugins');
  const ai = useSettings().assistant.on;
  const group = groupOf(one);
  const { sure, set: setSure } = useSure(`${one.id} ${one.state}`);
  const [own, setOwn] = useState(false);
  const { ask, busy, fault } = useAsk();
  const reported = useItem('update', one.id).item;
  const night = nightOf(plan);
  const install = (when: 'now' | When, anyway = false) =>
    ask(when === 'now' ? 'now' : 'later', () =>
      run('updates.install', { ids: [one.id], when, ...(anyway && { anyway }) }),
    );
  const twice = (key: string, go: () => unknown) => () => {
    if (sure !== key) return setSure(key);
    setSure(null);
    go();
  };
  const undo = (main = false) => (
    <button
      type="button"
      className={`act${main ? ' main' : ''}`}
      disabled={Boolean(busy)}
      onClick={twice('undo', () => ask('undo', () => run('updates.undo', { id: one.id })))}
    >
      {busy === 'undo' ? 'Starting…' : sure === 'undo' ? 'Confirm rollback' : `Roll back to ${one.installed}`}
    </button>
  );
  const warns = sure === 'undo' ? 'Restores the version, not the data' : undefined;
  const says = (text: ReactNode, tone = '') => (
    <span className={`up-takes${fault ? ' stop' : tone}`} role={fault ? 'alert' : undefined}>
      {fault ?? text}
    </span>
  );

  if (group === 'running' || group === 'undo' || cheer)
    return (
      <footer className="up-foot going">
        <Tide
          count={Math.max(1, one.steps.length)}
          at={cheer ? one.steps.length : stageOf(one.steps)}
          cheer={cheer ? 0.1 : undefined}
        />
        {may && one.undo && group === 'running' && undo()}
        {cheer
          ? says(one.state === 'rolledBack' ? `Back on ${one.installed}` : 'All checks passed')
          : says(
              warns ?? (isQueued(one.steps) ? 'Starts after another update' : 'Continues in the background'),
              warns && ' look',
            )}
      </footer>
    );
  if (one.fix?.state === 'busy')
    return (
      <footer className="up-foot going">
        <Tide count={1} at={0} />
        <span className="up-takes">{one.fix.step}</span>
      </footer>
    );
  const toGit = one.needs.includes('git') && mayLink;
  if (!may && toGit)
    return (
      <footer className="up-foot">
        <GitFirst />
      </footer>
    );
  if (!may)
    return (
      <footer className="up-foot">
        <span className="up-takes left">
          <Icon name="lock" size={16} /> No permission to install updates
        </span>
      </footer>
    );
  if (group === 'done')
    return (
      <footer className="up-foot settled">
        {one.undo ? (
          undo()
        ) : (
          <span className="up-takes left">
            <Icon name="undo" size={16} /> Rollback not supported
          </span>
        )}
        {says(warns ?? `Listed until ${format.clock((one.installedAt ?? serverNow()) + HOUR)}`, warns && ' look')}
      </footer>
    );
  if (own)
    return (
      <footer className="up-foot">
        <OwnTime
          onClose={() => setOwn(false)}
          onPick={(time) => {
            setOwn(false);
            void install(time);
          }}
        />
        {says('')}
      </footer>
    );

  const skipped = group === 'skipped' || group === 'back';
  const mends = one.grade !== 'ok' && (one.needs.includes('files') || one.needs.includes('retired'));
  const fixed = one.fix?.state === 'ready';
  const asks = one.grade === 'look' || group === 'failed' || one.grade === 'stop';
  const nowButton = (main: boolean, label = 'Install now') => (
    <button
      type="button"
      className={`act${main ? ' main' : ''}`}
      disabled={Boolean(busy)}
      onClick={
        asks
          ? twice('now', () => install('now', group === 'failed' || one.grade === 'stop'))
          : () => void install('now')
      }
    >
      {busy === 'now' ? 'Starting…' : asks && sure === 'now' ? 'Confirm install' : label}
    </button>
  );
  const planned = group === 'self' && one.planned !== 'rule';
  const cancel = () => ask('later', () => run('updates.cancel', { id: one.id }));
  const later = (main: boolean) => (
    <>
      <Flick
        main={main}
        on={planned}
        label={planned ? 'Scheduled' : `Schedule for ${night}`}
        run={() => void (planned ? cancel() : install('window'))}
      />
      {!planned && (
        <Times
          night={night}
          quiet={quiet}
          idle={one.target.kind === 'app'}
          onPick={(when) => void install(when)}
          onOwn={() => setOwn(true)}
        />
      )}
    </>
  );
  const skip = (
    <button
      type="button"
      className="up-quiet"
      disabled={Boolean(busy)}
      onClick={() => ask('skip', () => run('updates.skip', { id: one.id, skip: !skipped }))}
    >
      {skipped ? 'Undo skip' : 'Skip version'}
    </button>
  );
  const fix = (
    <>
      {ai && (
        <button
          type="button"
          className={`act${group === 'failed' ? '' : ' main'}`}
          disabled={Boolean(busy)}
          onClick={() => ask('fix', () => run('updates.mend', { id: one.id }))}
        >
          {busy === 'fix' ? 'Starting…' : one.fix?.state === 'failed' ? 'Retry fix' : 'Fix with AI'}
        </button>
      )}
      <Prompt id={one.id} main={!ai && one.grade === 'stop' && group !== 'failed'} />
    </>
  );

  if (group === 'failed')
    return (
      <footer className="up-foot">
        {one.undo && undo(true)}
        {nowButton(!one.undo, 'Install again')}
        {(mends || ai) && fix}
        {says(
          warns ?? (sure === 'now' ? 'Failed before, installs anyway' : 'Not installed again automatically'),
          sure ? ' look' : '',
        )}
      </footer>
    );
  if (group === 'back')
    return (
      <footer className="up-foot">
        <span className="up-takes left">
          <Icon name="check" size={16} className="good" /> Version {one.available} is skipped
        </span>
        <span className="grow" />
        {skip}
        {fault && says('')}
      </footer>
    );
  if (skipped)
    return (
      <footer className="up-foot">
        {skip}
        {says('')}
      </footer>
    );

  const first = one.after ? plan.all.find(({ id }) => id === one.after) : undefined;
  const cannot = reported?.cannot?.includes('updates');
  const blocked = one.grade === 'stop' && !fixed;
  const left = one.plannedAt !== null && one.planned === 'rule' ? one.plannedAt - serverNow() : 0;
  const takes =
    fixed && sure !== 'now'
      ? 'Not installed yet'
      : left > DAY
        ? `Installs in ${format.plural(Math.ceil(left / DAY), 'day')}`
        : sure === 'now'
          ? one.undo
            ? (one.downtime.expected ?? 0) >= 1000
              ? `About ${roughly(one.downtime.expected!, format)} of downtime`
              : ''
            : 'This cannot be rolled back'
          : one.takes
            ? `Takes about ${roughly(one.takes, format)}`
            : '';
  return (
    <footer className="up-foot">
      {cannot ? (
        <span className="up-takes left">
          <Icon name="lock" size={16} /> Installed on the machine itself
        </span>
      ) : toGit ? (
        <GitFirst />
      ) : first ? (
        <button type="button" className="act main" onClick={() => onPick(first.id)}>
          View {first.target.name} update
        </button>
      ) : blocked && one.move && mayChange ? (
        <Act
          id={`move-${one.id}`}
          label={`Move to ${one.move.name}`}
          done="Moved"
          main
          sure
          start={() => run('apps.apply', { id: one.target.id, change: { machines: [one.move!.machine] } })}
        />
      ) : mends && !fixed ? (
        <>
          {fix}
          {!blocked && nowButton(false)}
        </>
      ) : blocked ? (
        one.needs.includes('outage') && nowButton(false, 'Install anyway')
      ) : one.needs.includes('sessions') || (planned && one.planned === 'idle') ? (
        <>
          <Flick
            main
            on={planned}
            label={planned ? 'Scheduled' : 'Install on idle'}
            run={() => void (planned ? cancel() : install('idle'))}
          />
          {nowButton(false)}
        </>
      ) : fixed ? (
        <>
          {nowButton(true, 'Install with fix')}
          {later(false)}
        </>
      ) : one.grade === 'look' ? (
        <>
          {later(true)}
          {nowButton(false)}
        </>
      ) : (
        <>
          {nowButton(true)}
          {later(false)}
        </>
      )}
      {skip}
      {says(takes, sure === 'now' ? ' look' : '')}
    </footer>
  );
}
