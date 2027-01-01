import { AnimatePresence, motion } from 'motion/react';
import { Children, type ReactNode, type Ref, useEffect, useState } from 'react';
import { Settle, Working } from '../dither/busy';
import { type Running, useAction, useWork } from '../live/action';
import type { Offer } from '../live/kinds';
import { openView, type View } from '../state/ui';
import { Icon, type IconName } from './icon';
import { Name } from './name';

interface Look {
  label: string;
  done?: string;
  main?: boolean;
}
const SURE = 3000;
export function ActFace({
  work,
  label,
  done = 'Done',
  main,
  sure,
  disabled,
}: Look & { work: Running; sure?: boolean; disabled?: boolean }) {
  const [asked, setAsked] = useState(false);
  const { phase } = work;
  useEffect(() => {
    if (!asked) return;
    const timer = setTimeout(() => setAsked(false), SURE);
    return () => clearTimeout(timer);
  }, [asked]);
  const busy = phase === 'asking' || phase === 'busy' || phase === 'approval';
  const over = phase === 'done';
  const word = phase === 'failed' ? 'Retry' : phase === 'approval' ? 'Pending' : asked ? 'Confirm' : label;
  return (
    <button
      type="button"
      className={`act${main ? ' main' : ''}`}
      data-state={over ? 'done' : busy ? 'busy' : phase === 'failed' ? 'failed' : undefined}
      aria-disabled={busy || over}
      disabled={disabled}
      title={phase === 'failed' ? work.fault : phase === 'approval' ? 'Pending approval' : undefined}
      onClick={(event) => {
        event.stopPropagation();
        if (busy || over) return;
        if (sure && !asked) return setAsked(true);
        setAsked(false);
        work.run();
      }}
    >
      {busy && <Working />}
      {over && <Settle since={work.since} />}
      <span className="act-words">
        <span aria-hidden={over}>{word}</span>
        <span aria-hidden={!over}>{done}</span>
      </span>
    </button>
  );
}

export function Act({ id, start, ...look }: Look & { id: string; start: () => Promise<unknown>; sure?: boolean }) {
  return <ActFace work={useWork(id, start)} {...look} />;
}
export function ActionAct({
  action,
  on,
  input,
  label,
  done,
  main,
}: {
  action: Pick<Offer, 'id' | 'name' | 'done' | 'confirm' | 'strong'>;
  on?: { kind: string; id: string };
  input?: Record<string, unknown>;
  label?: string;
  done?: string;
  main?: boolean;
}) {
  const work = useAction(action.id, on, input);
  return (
    <ActFace
      work={work}
      label={label ?? action.name}
      done={done ?? action.done}
      main={main}
      sure={Boolean(action.confirm || action.strong)}
    />
  );
}

export function Go({ label, main, run }: { label: string; main?: boolean; run: () => void }) {
  return (
    <button
      type="button"
      className={`act${main ? ' main' : ''}`}
      onClick={(event) => {
        event.stopPropagation();
        run();
      }}
    >
      {label}
    </button>
  );
}

export const Chip = ({
  icon,
  from,
  size = 36,
  children,
}: {
  icon: IconName;
  from?: string;
  size?: number;
  children?: ReactNode;
}) => (
  <span className="app-card" data-from={from} style={{ width: size }}>
    {children}
    <Icon name={icon} size={Math.round(size * 0.48)} />
  </span>
);

const FILLED = 0.6;
export const rowsFor = (rows: number, shown: number) => Math.min(rows, Math.max(Math.ceil(rows * FILLED), shown));
export function Tasks({
  rows,
  flat,
  foot,
  open,
  className,
  children,
}: {
  rows?: number;
  flat?: boolean;
  foot?: boolean;
  open?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <ul
      className={`tasks${flat ? ' flat' : ''}${foot ? ' with-foot' : ''}${open ? ' open' : ''}${className ? ` ${className}` : ''}`}
      style={
        rows ? { gridTemplateRows: `repeat(${rowsFor(rows, Children.count(children))}, minmax(0, 1fr))` } : undefined
      }
    >
      <AnimatePresence initial={false} mode="popLayout">
        {children}
      </AnimatePresence>
    </ul>
  );
}

export interface TaskProps {
  lead: ReactNode;
  title: string;
  note?: ReactNode;
  tone?: 'bad' | 'warn' | 'off';
  side?: ReactNode;
  act?: ReactNode;
  go?: () => void;
  ref?: Ref<HTMLLIElement>;
}
export function Task({ lead, title, note, tone, side, act, go, ref }: TaskProps) {
  return (
    <motion.li
      ref={ref}
      layout="position"
      exit={{ opacity: 0, x: 28 }}
      transition={{ type: 'spring', visualDuration: 0.32, bounce: 0 }}
      className={`task${tone ? ` ${tone}` : ''}`}
    >
      {go && (
        <button
          type="button"
          className="task-hit"
          aria-label={`Open ${title}`}
          onClick={(event) => {
            event.stopPropagation();
            go();
          }}
        />
      )}
      <span className="task-lead">{lead}</span>
      <span className="task-text">
        <b className="cut">
          <Name>{title}</Name>
        </b>
        {note && <span className="cut">{note}</span>}
      </span>
      {side && <span className="task-side tab">{side}</span>}
      {act}
    </motion.li>
  );
}

export const opener = (id: string) => (key: string, view: View) => ({
  from: `${id}/${key}`,
  go: () => openView(view, `${id}/${key}`),
});
