import { type Ref, useState } from 'react';
import { useFormat, useMinute } from '../format';
import { useCall, useMe } from '../live/hooks';
import { type AnyItem, pluginOf } from '../live/kinds';
import { pushView } from '../state/ui';
import { ActionAct, Task, Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { Logo } from '../ui/logo';
import { ItemMark } from '../ui/mark';
import { Find } from '../ui/tabs';
import { sourceOf } from '../widgets/git/marks';
import { useCheck } from '../widgets/git/use-check';
import { isBroken, isOff, offerOf, type Synced, useSync } from '../widgets/git/use-sync';
import { Frame } from './Sheet';
import './git.css';

const MANY = 12;
interface Part {
  kind?: string;
  name?: string;
  namespace?: string;
  state?: string;
}
function Differences({ one }: { one: Synced }) {
  const plugin = one.from.find(({ plugin: id }) =>
    pluginOf(id)?.questions.some((ask) => ask.id === 'differences'),
  )?.plugin;
  const { data, state, fault } = useCall(
    'questions.ask',
    plugin ? { question: `${plugin}.differences`, kind: 'gitops', id: one.id, input: {} } : null,
    { fresh: 60_000 },
  );
  const parts = Array.isArray(data) ? (data as Part[]) : [];
  if (!plugin || (state === 'ready' && !parts.length)) return null;
  return (
    <ul className="differs">
      {state === 'loading' && <li className="quiet">Loading…</li>}
      {state === 'lost' && !parts.length && <li className="quiet">{fault}</li>}
      {parts.map((part) => (
        <li key={`${part.kind} ${part.namespace} ${part.name}`}>
          <span className="quiet">{part.kind}</span>
          <b className="cut">{part.name}</b>
          <span className="quiet">{part.state}</span>
        </li>
      ))}
    </ul>
  );
}

const words = { synced: 'Synced', syncing: 'Syncing…', outOfSync: 'Out of sync' } as const;
function Row({ one, may, ref }: { one: Synced; may: boolean; ref?: Ref<HTMLLIElement> }) {
  const format = useFormat();
  const sync = may ? offerOf(one, 'sync') : undefined;
  const wrong = isBroken(one) || isOff(one);
  const health = one.health === 'degraded' ? 'Degraded' : one.health === 'failed' ? 'Failed' : undefined;
  return (
    <Task
      ref={ref}
      go={() => pushView({ name: 'gitops', id: one.id })}
      lead={<ItemMark item={one as unknown as AnyItem} calm={!isBroken(one)} />}
      title={one.name}
      tone={isBroken(one) ? 'bad' : isOff(one) ? 'warn' : undefined}
      note={one.problem ?? health ?? one.path ?? one.branch}
      side={
        <span className="going">
          {health && one.problem ? `${words[one.state]}, ${health.toLowerCase()}` : words[one.state]}
          {one.syncedAt && !wrong ? ` ${format.age(one.syncedAt)}` : ''}
        </span>
      }
      act={sync && isOff(one) ? <ActionAct action={sync} on={one} main /> : undefined}
    />
  );
}
export default function Sync() {
  const format = useFormat();
  useMinute();
  const me = useMe();
  const may = me?.can.change !== 'block';
  const { list, state, off, broken, checkedAt } = useSync();
  const { check, since, able, fault } = useCheck(list.filter((one) => !isOff(one)));
  const [find, setFind] = useState('');
  const source = sourceOf(list[0]);
  const text = find.trim().toLowerCase();
  const shown = list.filter(({ name, path = '' }) => `${name} ${path}`.toLowerCase().includes(text));
  const differing = shown.filter((one) => isOff(one) || isBroken(one));
  const rest = shown.filter((one) => !differing.includes(one));
  const says = [broken.length && `${broken.length} failed`, off.length && `${off.length} out of sync`]
    .filter(Boolean)
    .join(', ');
  return (
    <Frame
      loading={state === 'loading'}
      lead={source?.logo ? <Logo name={source.logo} label={source.name} size={22} /> : <Icon name="sync" size={18} />}
      title={source?.name ?? 'GitOps status'}
      note={
        fault ? (
          <span className="bad">{fault}</span>
        ) : says ? (
          <span className={broken.length ? 'bad' : 'warn-text'}>{says}</span>
        ) : list.length ? (
          `${format.plural(list.length, 'app')} synced${checkedAt ? `, ${format.past(checkedAt)}` : ''}`
        ) : undefined
      }
      actions={
        able && (
          <button type="button" className="act" disabled={since !== null} onClick={() => void check()}>
            {since === null ? 'Check all' : 'Checking…'}
          </button>
        )
      }
      bar={list.length > MANY && <Find label="Search apps" value={find} onValueChange={setFind} />}
    >
      {differing.map((one) => (
        <div key={one.id} className="sync-off">
          <Tasks open>
            <Row one={one} may={may} />
          </Tasks>
          <Differences one={one} />
        </div>
      ))}
      <Tasks open>
        {rest.map((one) => (
          <Row key={one.id} one={one} may={may} />
        ))}
      </Tasks>
      {!shown.length && state !== 'loading' && (
        <p className="none">
          {find ? `No results for “${find}”` : state === 'lost' ? 'No connection' : 'No GitOps apps found'}
        </p>
      )}
    </Frame>
  );
}
