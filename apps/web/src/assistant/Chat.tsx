import type { Placed, TalkPart, TalkTurn } from '@labstead/protocol';
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Inside } from '../board/Inside';
import { GAP, ROW } from '../board/pack';
import { TextShimmer } from '../components/arc/text-shimmer/text-shimmer';
import { Working } from '../dither/busy';
import { still } from '../dither/engine';
import { useMay } from '../live/hooks';
import { spanOf } from '../state/boards';
import { changeBoard, usePage } from '../state/pages';
import { openView, ui, useUi } from '../state/ui';
import { Go } from '../ui/act';
import { Icon, isIcon } from '../ui/icon';
import { Logo } from '../ui/logo';
import { isOffered } from '../widgets/offer';
import { widgetOf } from '../widgets/registry';
import { ApprovalCard, BlockedCard } from './Cards';
import { closeTalk, type Shown } from './talks';

type Part<T extends TalkPart['type']> = Extract<TalkPart, { type: T }>;
const only = <T extends TalkPart['type']>(parts: TalkPart[], type: T) =>
  parts.filter((part): part is Part<T> => part.type === type);

export function Chat({ shown }: { shown: Shown }) {
  const list = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const pairs = useMemo(() => pairsOf(shown.turns), [shown.turns]);
  const count = pairs.length;
  useLayoutEffect(() => {
    const node = list.current!;
    const newest = node.lastElementChild as HTMLElement | null;
    if (!newest) return;
    follow.current = true;
    const watch = new ResizeObserver(() => {
      if (follow.current && newest !== node.firstElementChild)
        node.scrollTo({ top: newest.offsetTop, behavior: still() ? 'auto' : 'smooth' });
    });
    watch.observe(newest);
    return () => watch.disconnect();
  }, [count]);
  const release = () => void (follow.current = false);
  return (
    <>
      <h2 className="chat-title">{shown.title}</h2>
      <div
        ref={list}
        className="chat"
        role="log"
        aria-label="Assistant"
        onWheel={release}
        onTouchMove={release}
        onScroll={({ currentTarget }) => currentTarget.toggleAttribute('data-scrolled', currentTarget.scrollTop > 2)}
      >
        {pairs.map(({ question, turn }, i) => (
          <Reply key={question?.id ?? turn?.id} question={i > 0 ? question : undefined} turn={turn} />
        ))}
      </div>
    </>
  );
}
function pairsOf(turns: TalkTurn[]) {
  const pairs: { question?: TalkTurn; turn?: TalkTurn }[] = [];
  for (const turn of turns) {
    const last = pairs.at(-1);
    if (turn.from === 'user') pairs.push({ question: turn });
    else if (last && !last.turn) last.turn = turn;
    else pairs.push({ turn });
  }
  return pairs;
}
const wordsOf = (turn: TalkTurn) => only(turn.parts, 'text').map((part) => part.text);

function Reply({ question, turn }: { question?: TalkTurn; turn?: TalkTurn }) {
  const [open, setOpen] = useState(false);
  const may = useMay('pages');
  const { board, widgets: placed } = usePage();
  const parts = turn?.parts ?? [];
  const paragraphs = useMemo(
    () =>
      only(parts, 'text').flatMap(({ text }, answer) =>
        text.split(/\n\s*\n/).map((words, i) => ({ words, lead: !answer && !i })),
      ),
    [parts],
  );
  const steps = only(parts, 'step');
  const busy = turn?.state === 'streaming';
  const ask = question && <h3 className="turn-ask">{wordsOf(question).join(' ')}</h3>;
  const now = steps.findLast((step) => step.state === 'busy');
  const mark = (
    <span className="app-card" style={{ width: 30 }}>
      {busy && <Working />}
      {turn?.model?.logo ? (
        <Logo name={turn.model.logo} label={turn.model.name} size={16} />
      ) : (
        <Icon name="ai" size={15} />
      )}
    </span>
  );
  const fault = turn?.state === 'failed' ? (turn.fault ?? 'No answer') : undefined;
  if (!paragraphs.length && (busy || !fault))
    return (
      <article className="turn">
        {ask}
        <div className="turn-now">
          {mark}
          {busy ? <TextShimmer key={now?.text}>{now?.text ?? 'Thinking…'}</TextShimmer> : 'Stopped'}
        </div>
      </article>
    );

  const shown = only(parts, 'widget')
    .filter((part) => isOffered(part.kind, part.source))
    .map(
      (part, i): Placed => ({
        id: `answer-${turn!.id}-${i}`,
        kind: part.kind,
        size: part.size,
        ...(part.source ? { source: part.source } : {}),
        ...(part.style ? { style: part.style } : {}),
      }),
    );
  const fresh = shown.filter((one) => !placed.some((old) => old.kind === one.kind && old.source === one.source));
  const add = () => {
    const made = fresh.map((one) => ({ ...one, id: `${one.id}-${Date.now().toString(36)}` }));
    closeTalk();
    changeBoard((list) => [...list, ...made]);
    ui.set({ fresh: made[0]!.id });
  };
  const word = steps.length === 1 ? 'step' : 'steps';
  return (
    <article className="turn">
      {ask}
      <div className="turn-body">
        <div className="turn-text">
          {paragraphs.map(({ words, lead }, i) => (
            <p key={i} className={lead ? 'turn-lead' : undefined}>
              <Lines text={words} />
            </p>
          ))}
          {fault && (
            <p className={paragraphs.length ? 'turn-fault' : 'turn-lead'} role="alert">
              {fault}
            </p>
          )}
          {busy ? (
            now && (
              <p className="turn-now">
                <TextShimmer key={now.text}>{now.text}</TextShimmer>
              </p>
            )
          ) : (
            <div className="turn-acts">
              {may && board && fresh.length > 0 && <Go label={`Add to ${board.name}`} run={add} />}
              {(steps.length > 0 || turn?.state === 'stopped') && (
                <button type="button" className="turn-steps" aria-expanded={open} onClick={() => setOpen(!open)}>
                  {turn?.state === 'stopped' ? 'Stopped' : `${steps.length} ${word}`}
                  <Icon name="fold" size={15} />
                </button>
              )}
            </div>
          )}
          {open && (
            <ul className="turn-list">
              {steps.map((step, i) => (
                <li key={i} data-failed={step.state === 'failed' || undefined}>
                  <Icon name={isIcon(step.icon) ? step.icon : 'check'} size={15} />
                  {step.text}
                </li>
              ))}
            </ul>
          )}
        </div>
        <Beside parts={parts} widgets={shown} turn={turn!} question={question} />
      </div>
    </article>
  );
}
const Lines = ({ text }: { text: string }) =>
  text.split('\n').map((line, i) => (
    <Fragment key={i}>
      {i > 0 && <br />}
      {line.replace(/^[-*] /, '• ')}
    </Fragment>
  ));

function Beside({
  parts,
  widgets,
  turn,
}: {
  parts: TalkPart[];
  widgets: Placed[];
  turn: TalkTurn;
  question?: TalkTurn;
}) {
  const diffs = only(parts, 'diff');
  const approvals = only(parts, 'approval');
  const blocked = only(parts, 'blocked');
  const cards = approvals.length + blocked.length;
  if (!cards && !widgets.length) return null;
  return (
    <div className="turn-side">
      {approvals.map(({ task }, i) => (
        <ApprovalCard key={task} id={task} diffs={i === approvals.length - 1 ? diffs : []} />
      ))}
      {blocked.map((part, i) => (
        <BlockedCard
          key={`${part.action} ${part.on?.id}`}
          part={part}
          diffs={approvals.length || i ? [] : diffs}
          id={turn.id}
        />
      ))}
      {widgets.length > 0 && <Widgets list={widgets} />}
    </div>
  );
}
function Widgets({ list: all }: { list: Placed[] }) {
  const narrow = useUi((now) => now.cols) === 2;
  const list = all.map((widget) =>
    narrow && widget.size === '1x1' && widgetOf(widget.kind, widget.source)?.sizes.includes('2x1')
      ? { ...widget, size: '2x1' as const }
      : widget,
  );
  const wide = list.reduce((sum, widget) => sum + spanOf(widget.size)[0], 0);
  return (
    <div className="shown" style={{ ['--cols' as string]: Math.min(3, wide), gridAutoRows: ROW, gap: GAP }}>
      {list.map((widget, i) => {
        const kind = widgetOf(widget.kind, widget.source)!;
        const [w, h] = spanOf(widget.size);
        return (
          <article
            key={widget.id}
            className="tile"
            data-from={widget.id}
            style={{ gridColumn: `span ${w}`, gridRow: `span ${h}`, ['--i' as string]: i }}
            onClick={(event) =>
              !(event.target as HTMLElement).closest('button:not(.cover), a, input, [role=switch]') &&
              openView(kind.view(widget.source), widget.id)
            }
          >
            <div className="skin" />
            <div className="inside">
              <button type="button" className="cover" aria-label={`Open ${kind.name}`} />
              <Inside widget={widget} />
            </div>
          </article>
        );
      })}
    </div>
  );
}
