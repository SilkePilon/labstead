import { useRef, useState } from 'react';
import { Working } from '../../dither/busy';
import { useFormat } from '../../format';
import { fileDiff } from '../../lib/diff';
import { faultOf } from '../../live/call';
import type { ItemOf } from '../../live/kinds';
import { Files } from '../../ui/code';
import { Flow, type FlowStep } from '../../ui/flow';
import { Icon, type IconName } from '../../ui/icon';
import { Step } from '../../ui/step';
import { type AppSetup, apply, change, closePull, discard, forgetWork, merge, usePlan } from './state';

const stepsOf = (way: 'direct' | 'commit' | 'pull', restarts: boolean): FlowStep[] => {
  const running: FlowStep = { name: 'Running', doing: 'Starting…', icon: 'play' };
  if (way === 'direct') return [{ name: 'Saved', doing: 'Saving…', icon: 'file' }, running];
  return [
    way === 'pull'
      ? { name: 'Merged', doing: 'Merging…', icon: 'merge' }
      : { name: 'Committed', doing: 'Committing…', icon: 'commit' },
    { name: 'Rolled out', doing: 'Rolling out…', icon: 'sync' },
    ...(restarts ? [running] : []),
  ];
};
const saveWords = (name: string) => ({ direct: 'Apply', commit: 'Commit', pull: `Create ${name}` }) as const;

const firstUp = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const hasPending = ({ rows, stage }: AppSetup) => rows.length > 0 || stage !== 'idle';

export interface Chip {
  id: string;
  icon: IconName;
  name: string;
  from?: string;
  to: string;
  undo: () => void;
}
export interface Edit {
  rows: Chip[];
  input: Parameters<typeof apply>[1] | null;
  restarts: boolean;
  around: number;
  discard: () => void;
}

export function Pending({ app, setup, edit }: { app: ItemOf<'app'>; setup: AppSetup; edit?: Edit }) {
  const format = useFormat();
  const { view, base, draft, pending, trouble, again } = setup;
  const own: Edit = edit ?? {
    rows: setup.rows.map((row) => ({ ...row, undo: () => change(app.id, base, row.undo) })),
    input: { change: draft },
    restarts: setup.restarts,
    around: 0,
    discard: () => discard(app.id),
  };
  const last = useRef(own);
  if (own.rows.length) last.current = own;
  const held = useRef(setup.stage);
  if (own.rows.length || setup.stage !== 'idle') held.current = setup.stage;
  const stage = held.current;
  const { rows, restarts } = last.current;
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [fault, setFault] = useState('');
  const calm = stage === 'idle' || stage === 'failed';
  const { plan, fault: refused, busy } = usePlan(app.id, calm && own.rows.length ? own.input : null);
  const way = pending?.pull ? 'pull' : (plan?.way ?? view?.way ?? 'direct');
  const name = pending?.pull?.name ?? plan?.pulls ?? view?.pulls ?? 'pull request';
  const steps = useRef(stepsOf(way, restarts));
  if (stage !== 'done') steps.current = stepsOf(way, restarts);
  const at =
    stage === 'done'
      ? steps.current.length
      : stage === 'writing' || (stage === 'asking' && way !== 'pull')
        ? 0
        : stage === 'syncing'
          ? 1
          : stage === 'starting'
            ? steps.current.length - 1
            : -1;
  const files = (pending?.files ?? plan?.files ?? []).map((file) => fileDiff(file, own.around));
  const faults = plan?.faults ?? [];
  const wrong = refused ?? (edit && faults.length ? format.plural(faults.length, 'mistake') : faults[0]?.text);
  const down = plan?.down ?? null;
  const checking = calm && stage !== 'failed' && busy && !wrong;
  const note =
    stage === 'failed'
      ? (trouble ?? 'Not saved')
      : stage === 'approval'
        ? 'Pending approval'
        : stage === 'opening' || (stage === 'asking' && way === 'pull')
          ? `Opening ${name}…`
          : wrong
            ? wrong
            : checking
              ? 'Checking change…'
              : !restarts || plan?.restarts === false
                ? 'No downtime'
                : down
                  ? `${format.lasted(down)} of downtime`
                  : 'The app restarts';
  const pull = pending?.pull;
  const checks =
    pull?.checks === 'running' ? 'Checks are running' : pull?.checks === 'failed' ? 'Checks failed' : pull?.blocked;
  return (
    <div className="pend">
      <ul className="pend-list">
        {rows.map((row) => (
          <li key={row.id}>
            <Icon name={row.icon} size={14} />
            <b className="cut">{row.name}</b>
            {row.from ? <Step from={row.from} to={row.to} /> : <span>{row.to}</span>}
            {calm && (
              <button type="button" aria-label={`Undo ${row.name}`} onClick={row.undo}>
                <Icon name="close" size={13} weight={2} />
              </button>
            )}
          </li>
        ))}
      </ul>
      {open && (calm || stage === 'open') && files.length > 0 && <Files className="pend-diff" files={files} fixed />}
      {at >= 0 ? (
        <Flow steps={steps.current} at={at} />
      ) : stage === 'open' && pending ? (
        <div className="pend-act">
          <span className="pend-note" data-state="open">
            <Icon name="pull" size={17} />
            <span className="cut">
              {pull ? (
                <a className="link" href={pull.link} target="_blank" rel="noreferrer">
                  {firstUp(name)} {pull.id}
                </a>
              ) : (
                `${firstUp(name)} opened`
              )}
              {(fault || trouble || checks) && (
                <span className={fault || trouble ? 'bad' : 'quiet'}> {fault || trouble || checks}</span>
              )}
            </span>
          </span>
          <button type="button" className="up-quiet" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Hide diff' : 'View diff'}
          </button>
          <button
            type="button"
            className="up-quiet"
            disabled={closing}
            onClick={() => {
              setClosing(true);
              setFault('');
              closePull(app.id, pending, again).then(
                () => setClosing(false),
                (error) => {
                  setFault(faultOf(error));
                  setClosing(false);
                },
              );
            }}
          >
            {closing ? 'Closing…' : `Close ${name}`}
          </button>
          <button
            type="button"
            className="act main"
            disabled={Boolean(pull?.blocked) || pull?.checks === 'running'}
            onClick={() => void merge(app.id, pending)}
          >
            Merge
          </button>
        </div>
      ) : (
        <div className="pend-act">
          <span className="pend-note" data-state={calm ? undefined : stage}>
            {(!calm || checking) && (
              <span className="app-card" style={{ width: 26 }}>
                <Working />
              </span>
            )}
            {calm && (stage === 'failed' || wrong) ? (
              <Icon name="alert" size={17} className="warn-text" />
            ) : calm && restarts && !checking ? (
              <Icon name="restart" size={16} />
            ) : null}
            <span className={stage === 'failed' || wrong ? 'pend-fault' : undefined}>{note}</span>
          </span>
          {calm && (
            <>
              <button
                type="button"
                className="up-quiet"
                aria-expanded={open}
                disabled={!files.length}
                onClick={() => setOpen(!open)}
              >
                {open ? 'Hide diff' : 'View diff'}
              </button>
              <button
                type="button"
                className="up-quiet"
                onClick={() => (own.rows.length ? own.discard() : forgetWork(app.id))}
              >
                Discard
              </button>
              <button
                type="button"
                className="act main"
                disabled={busy || Boolean(wrong) || !own.rows.length}
                onClick={() => own.input && void apply(app.id, own.input)}
              >
                {stage === 'failed' ? 'Retry' : saveWords(name)[way]}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
