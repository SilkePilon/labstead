import type { Blocked, TalkPart, Task } from '@labstead/protocol';
import { useState } from 'react';
import { Button } from '../components/arc/button/button';
import { Working } from '../dither/busy';
import { fileDiff } from '../lib/diff';
import { useWork } from '../live/action';
import { faultOf, run } from '../live/call';
import { useItem, useMay, useTask } from '../live/hooks';
import type { AnyItem } from '../live/kinds';
import { ActFace } from '../ui/act';
import { Files } from '../ui/code';
import { Icon } from '../ui/icon';
import { ItemMark } from '../ui/mark';
import { setMode, useMode } from './Menus';

type Diff = Extract<TalkPart, { type: 'diff' }>;
const AROUND = 2;

export function Head({ on, title, note }: { on?: Task['on']; title: string; note?: string }) {
  const { item } = useItem(on?.kind ?? 'app', on?.id);
  return (
    <div className="proposal-head">
      {item ? (
        <ItemMark item={item as AnyItem} size={34} calm />
      ) : (
        <span className="app-card" style={{ width: 34 }}>
          <Icon name="ai" size={16} />
        </span>
      )}
      <b className="cut">{title}</b>
      {note && <span className="hint">{note}</span>}
    </div>
  );
}
export const Changes = ({ diffs }: { diffs: Diff[] }) =>
  diffs.length > 0 && <Files files={diffs.map((diff) => fileDiff(diff, AROUND))} open={diffs.length === 1} />;

const titleOf = ({ what, on }: Pick<Task, 'what' | 'on'>) =>
  on && !what.toLowerCase().includes(on.name.toLowerCase()) ? `${what} ${on.name}` : what;
const endings: Partial<Record<Task['state'], string>> = {
  done: 'Done',
  failed: 'Failed',
  declined: 'Declined',
  stopped: 'Stopped',
};

export function Decide({ task }: { task: Task }) {
  const [fault, setFault] = useState<string>();
  const [sent, setSent] = useState(false);
  const answer = (yes: boolean) => {
    setSent(true);
    setFault(undefined);
    run('tasks.approve', { id: task.id, yes }).catch((error) => {
      setSent(false);
      setFault(faultOf(error));
    });
  };
  return (
    <>
      <Button size="sm" disabled={sent} onClick={() => answer(true)}>
        Approve
      </Button>
      <Button size="sm" variant="ghost" disabled={sent} onClick={() => answer(false)}>
        Decline
      </Button>
      <span className="hint cut" role={fault ? 'alert' : undefined}>
        {fault ?? 'Pending approval'}
      </span>
    </>
  );
}
export function Progress({ task }: { task: Task }) {
  const ended = endings[task.state];
  return (
    <div className="proposal-state" role="status">
      <span className="app-card" style={{ width: 24 }}>
        {!ended && <Working />}
        {ended && (
          <Icon name={task.state === 'done' ? 'check' : task.state === 'failed' ? 'failed' : 'close'} size={13} />
        )}
      </span>
      <span className="cut">
        {task.state === 'failed' ? (task.fault ?? ended) : (ended ?? task.steps.at(-1)?.text ?? 'Running…')}
      </span>
    </div>
  );
}
export function ApprovalCard({ id, diffs }: { id: string; diffs: Diff[] }) {
  const task = useTask(id);
  if (!task) return null;
  return (
    <div className="proposal">
      <Head on={task.on} title={titleOf(task)} />
      <Changes diffs={diffs} />
      <div className="proposal-foot">
        {task.state === 'approval' ? <Decide task={task} /> : <Progress task={task} />}
      </div>
    </div>
  );
}

export function BlockedCard({ part, diffs, id }: { part: Blocked; diffs: Diff[]; id: string }) {
  const mode = useMode();
  const may = useMay('access');
  const { action, on, input = {}, label } = part;
  const work = useWork(`blocked ${id} ${action} ${on?.id ?? ''}`, () =>
    run('actions.run', { action, ...(on ? { kind: on.kind, id: on.id } : {}), input }),
  );
  const direct = action !== 'change' && on?.kind !== 'update';
  const name = on ? label.replace(on.name, '').trim() || label : label;
  return (
    <div className="proposal">
      <Head on={on} title={label} />
      <Changes diffs={diffs} />
      <div className="proposal-foot">
        {direct && (
          <fieldset disabled={mode === 'read'}>
            <ActFace work={work} label={name} main />
          </fieldset>
        )}
        {mode === 'read' ? (
          <span className="hint">
            {may ? (
              <button type="button" className="link" onClick={() => setMode('ask', may)}>
                Allow with approval
              </button>
            ) : (
              'Blocked by the permission mode'
            )}
          </span>
        ) : (
          <span className="hint cut">{work.fault ?? (direct ? '' : 'Ask again to propose it')}</span>
        )}
      </div>
    </div>
  );
}
