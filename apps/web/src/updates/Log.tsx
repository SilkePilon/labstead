import type { Task, TaskLog } from '@labstead/protocol';
import { AnimatePresence, motion } from 'motion/react';
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { installEdges } from '../dither/edge';
import { type Format, useFormat } from '../format';
import { useTask, useTasks } from '../live/hooks';
import { copyText } from '../ui/copy';
import { Icon } from '../ui/icon';
import { slide } from './List';
import { type Block, blocksOf, reasonAt, textOf } from './log-parts';
import { useLines } from './use-lines';
import './log.css';

const NEAR_END = 24;
const COPIED = 2200;
const ROOM = 44;
const SLIDE = 480;

const Part = memo(function Part({ block, why, format }: { block: Block; why?: number; format: Format }) {
  return (
    <div className="trail-block" style={{ containIntrinsicBlockSize: `auto ${block.lines.length * 19}px` }}>
      {block.left > 0 && <p className="trail-left tab">{format.plural(block.left, 'line')} left out</p>}
      {block.part && (
        <p className="trail-part">
          <span>{block.part}</span>
          <span className="tab">{format.clock(block.time)}</span>
        </p>
      )}
      {block.lines.map(({ at, text, level }) => (
        <p key={at} className={level} data-why={at === why || undefined}>
          {level && <span className="unseen">{level === 'error' ? 'Error: ' : 'Warning: '}</span>}
          {text}
        </p>
      ))}
    </div>
  );
});

function reveal(line: HTMLElement) {
  const pane = line.closest<HTMLElement>('.up-scroll');
  if (!pane || pane.matches(':hover')) return;
  const hidden = line.getBoundingClientRect().bottom + ROOM - pane.getBoundingClientRect().bottom;
  if (hidden > 0) pane.scrollTop += hidden;
}

function CopyLog({ text }: { text: () => string }) {
  const [state, setState] = useState<'done' | 'failed' | null>(null);
  useEffect(() => {
    if (!state) return;
    const timer = setTimeout(() => setState(null), COPIED);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <button type="button" onClick={async () => setState((await copyText(text())) ? 'done' : 'failed')}>
      <Icon name={state === 'done' ? 'check' : 'copy'} size={14} />
      {state === 'done' ? 'Copied' : state === 'failed' ? 'Copy failed' : 'Copy log'}
    </button>
  );
}

function Lines({ id, log, going, why }: { id: string; log: TaskLog; going: boolean; why?: string | true }) {
  const format = useFormat();
  const { lines, fault } = useLines(log, true);
  const blocks = useMemo(() => blocksOf(lines), [lines]);
  const reason = useMemo(() => (why ? reasonAt(lines, why === true ? undefined : why) : undefined), [lines, why]);
  const complete = (lines.at(-1)?.at ?? 0) >= log.lines;
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const stick = useRef(going);
  const shown = useRef<number | undefined>(undefined);
  const [behind, setBehind] = useState(false);

  useLayoutEffect(installEdges, []);
  useLayoutEffect(() => {
    const node = box.current!;
    const follow = () => {
      if (stick.current) node.scrollTop = node.scrollHeight;
    };
    const watch = new ResizeObserver(follow);
    watch.observe(inner.current!);
    return () => watch.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (reason === undefined || !complete || shown.current === reason) return;
    shown.current = reason;
    stick.current = false;
    const node = box.current!;
    const show = () => {
      const line = node.querySelector<HTMLElement>('[data-why]');
      if (!line) return;
      const from = line.getBoundingClientRect().top - node.getBoundingClientRect().top;
      node.scrollTop += from - node.clientHeight / 2;
      reveal(line);
    };
    show();
    const timer = setTimeout(show, SLIDE);
    return () => clearTimeout(timer);
  }, [reason, complete]);

  const toEnd = () => {
    stick.current = true;
    setBehind(false);
    box.current!.scrollTop = box.current!.scrollHeight;
  };
  return (
    <div id={id} className="trail">
      <div
        ref={box}
        className="trail-lines"
        role="region"
        aria-label="Log lines"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard has to reach what scrolls
        tabIndex={0}
        style={{ minHeight: `min(var(--trail-tall), ${log.lines * 19 + 30}px)` }}
        onScroll={({ currentTarget: node }) => {
          const low = node.scrollHeight - node.clientHeight - node.scrollTop < NEAR_END;
          stick.current = low;
          if (low === behind) setBehind(!low);
        }}
      >
        <div ref={inner}>
          {blocks.map((block) => (
            <Part
              key={block.key}
              block={block}
              why={block.lines.some(({ at }) => at === reason) ? reason : undefined}
              format={format}
            />
          ))}
          {!lines.length && <p className="trail-left trail-wait">{fault ?? 'Loading…'}</p>}
        </div>
      </div>
      <div className="trail-foot">
        <CopyLog text={() => textOf(blocks)} />
        {behind && (
          <button type="button" onClick={toEnd}>
            <Icon name="down" size={14} /> {going ? 'Follow' : 'Go to end'}
          </button>
        )}
      </div>
    </div>
  );
}

export function Log({
  log,
  task: taskId,
  busy,
  why,
}: {
  log?: TaskLog;
  task?: string;
  busy?: boolean;
  why?: string | true;
}) {
  const format = useFormat();
  const body = useId();
  const task = useTask(taskId);
  const now: (TaskLog & { last?: string }) | undefined = task?.log ?? log;
  const going = busy ?? task?.state === 'busy';
  const [open, setOpen] = useState(Boolean(why));
  const [byHand, setByHand] = useState(false);
  const before = useRef(Boolean(why));
  useEffect(() => {
    if (why && !before.current) setOpen(true);
    before.current = Boolean(why);
  }, [why]);
  if (!now?.lines) return null;
  return (
    <div className="files">
      <section className="file trailed" data-open={open || undefined} data-small={!byHand || undefined}>
        <button
          type="button"
          className="file-head"
          aria-expanded={open}
          aria-controls={open ? body : undefined}
          onClick={() => {
            setByHand(true);
            setOpen(!open);
          }}
        >
          <Icon name="lines" size={16} />
          <b>Log</b>
          <span className="cut">{going && !open ? now.last : ''}</span>
          <span className="file-count tab">{format.plural(now.lines, 'line')}</span>
          <Icon name="fold" size={16} weight={1.8} className="file-fold" />
        </button>
        <AnimatePresence initial={false}>
          {open && (
            <motion.div
              key="body"
              className="file-body"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={slide}
            >
              <Lines key={now.id} id={body} log={now} going={going} why={why} />
            </motion.div>
          )}
        </AnimatePresence>
      </section>
    </div>
  );
}

const shownIn: ReadonlySet<Task['state']> = new Set(['busy', 'done', 'failed']);
const FRESH = 10 * 60_000;
export function LogOf({ kind, id, kinds }: { kind: string; id: string; kinds?: readonly Task['kind'][] }) {
  const task = useTasks()
    .filter(
      (one) =>
        one.log &&
        one.on?.kind === kind &&
        one.on.id === id &&
        shownIn.has(one.state) &&
        (!kinds || kinds.includes(one.kind)) &&
        (one.ended === null || Date.now() - one.ended < FRESH),
    )
    .sort((a, b) => b.started - a.started)[0];
  return task ? <Log key={task.id} task={task.id} log={task.log} why={task.fault} /> : null;
}
