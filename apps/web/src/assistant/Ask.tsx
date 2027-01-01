import type { TalkHead } from '@labstead/protocol';
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from 'motion/react';
import { type ComponentProps, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { still } from '../dither/engine';
import { useList } from '../live/hooks';
import { openView, ui, useUi } from '../state/ui';
import { Drop } from '../ui/drop';
import { Icon } from '../ui/icon';
import { later, whenIdle } from '../ui/later';
import { Written } from '../ui/written';
import type { Chat as ChatOf } from './Chat';
import { ModelMenu, ModeMenu } from './Menus';
import { ask, closeTalk, follow, isBusy, openTalk, returnToTalk, stop, talks } from './talks';
import './assistant.css';

const Chat = later<ComponentProps<typeof ChatOf>>(() => import('./Chat').then(({ Chat }) => ({ default: Chat })));

const LINE = 24;
const ROOM = 36;
const ROWS = 6;
const RECENT = 6;
const LONG = 64;
const spring = { type: 'spring', visualDuration: 0.36, bounce: 0 } as const;
const wantsWidget = (question: string) => /\bwidget\b/i.test(question) && !/^(what|why|how|which)\b/i.test(question);
const recent = (heads: readonly TalkHead[]) =>
  [...new Map([...heads].sort((a, b) => a.time - b.time).map((head) => [head.title.slice(0, LONG), head])).values()]
    .reverse()
    .slice(0, RECENT);
const covered = '.sheet, [data-radix-popper-content-wrapper]';

export default function Ask() {
  const editing = useUi((now) => now.editing);
  const page = useUi((now) => now.page);
  const shown = talks.use((now) => now.open);
  const heads = useList('talks');
  const [text, setText] = useState('');
  const [on, setOn] = useState(false);
  const [tall, setTall] = useState(0);
  const [last, setLast] = useState(shown);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const busy = isBusy(shown);
  const open = Boolean(shown);
  const drawn = shown ?? last;

  const inner = useRef<HTMLDivElement>(null);
  const start = useRef(LINE + ROOM);
  const wasOpen = useRef(false);
  const high = useMotionValue(0);
  const lift = useMotionValue(0);
  const fade = useTransform(lift, (y) => Math.max(0, 1 + y / 20));
  useEffect(returnToTalk, []);
  useEffect(() => whenIdle(() => void Chat.load().catch(() => {})), []);
  useLayoutEffect(() => {
    const node = inner.current!;
    const watch = new ResizeObserver(() => setTall(node.offsetHeight));
    watch.observe(node);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (shown) return setLast(shown);
    const timer = setTimeout(() => setLast(null), 700);
    return () => clearTimeout(timer);
  }, [shown]);
  useLayoutEffect(() => {
    const goal = open ? inner.current!.offsetHeight : 0;
    const first = open && !wasOpen.current;
    wasOpen.current = open;
    if (still()) return high.jump(goal);
    if (first) {
      high.jump(start.current);
      lift.jump(-start.current);
    }
    const runs = [animate(high, goal, spring), animate(lift, 0, spring)];
    return () => {
      for (const run of runs) run.stop();
    };
  }, [open, tall]);
  useLayoutEffect(() => {
    const place = () =>
      box.current?.style.setProperty('--top', `${Math.max(0, Math.round(box.current.getBoundingClientRect().top))}px`);
    place();
    addEventListener('resize', place);
    return () => removeEventListener('resize', place);
  }, [open]);

  const head = heads.find((one) => one.id === shown?.id);
  const settled = shown?.turns.at(-1)?.state;
  useEffect(() => {
    if (head?.state === 'streaming' && settled && settled !== 'streaming') void follow(head.id);
  }, [head?.state, settled]);

  const fit = () => {
    const node = field.current!;
    node.style.height = '0px';
    const next = Math.min(ROWS * LINE, node.scrollHeight - ROOM) + ROOM;
    node.style.height = `${next}px`;
    box.current!.toggleAttribute('data-tall', next > LINE + ROOM);
  };
  useLayoutEffect(fit, [text]);

  const send = () => {
    const question = text.trim();
    if (!question || busy) return;
    start.current = field.current!.offsetHeight;
    setText('');
    if (wantsWidget(question) && !open) openView({ name: 'maker', tab: question }, 'ask');
    else ask(question);
    field.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && talks.get().open && !event.defaultPrevented && !document.querySelector(covered)) {
        event.preventDefault();
        closeTalk();
      }
      if (
        event.key !== '/' ||
        event.metaKey ||
        event.ctrlKey ||
        ui.get().open ||
        (event.target as HTMLElement).closest('input, textarea, [contenteditable]')
      )
        return;
      event.preventDefault();
      ui.set({ editing: false, panel: null, selected: null });
      field.current?.focus();
    };
    addEventListener('keydown', keys);
    return () => removeEventListener('keydown', keys);
  }, []);
  const before = useRef({ page, editing });
  useEffect(() => {
    if (before.current.page !== page || editing) closeTalk();
    before.current = { page, editing };
  }, [page, editing]);

  const placeholder = open ? 'Ask a follow-up' : 'Ask anything';
  return (
    <div className="ask" inert={editing}>
      <AnimatePresence>
        {open && (
          <motion.div
            className="veil"
            onClick={closeTalk}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          />
        )}
      </AnimatePresence>
      <div ref={box} data-from="ask" className="ask-card" data-open={open || undefined}>
        <motion.div className="ask-panel" style={{ height: high }} inert={!open}>
          <div ref={inner}>
            {drawn && (
              <Suspense fallback={null}>
                <Chat shown={drawn} />
              </Suspense>
            )}
          </div>
        </motion.div>
        {open && (
          <button
            type="button"
            className="ask-close"
            aria-label="Close"
            onClick={(event) => {
              closeTalk();
              if (event.detail === 0) field.current?.focus({ preventScroll: true });
            }}
          >
            <Icon name="close" size={18} />
          </button>
        )}
        <motion.div
          className="ask-row"
          style={{ marginTop: lift, opacity: fade }}
          onClick={(event) => event.target === event.currentTarget && field.current?.focus()}
        >
          <textarea
            ref={field}
            rows={1}
            value={text}
            placeholder={placeholder}
            aria-label={placeholder}
            maxLength={8000}
            spellCheck={false}
            onFocus={() => setOn(true)}
            onBlur={() => setOn(false)}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                send();
              } else if (event.key === 'Escape' && !open) field.current?.blur();
            }}
          />
          <div className="ask-tools">
            {heads.length > 0 && !open && (
              <Drop
                label="Recent"
                icon={<Icon name="history" size={16} />}
                items={recent(heads).map(({ id, title }) => ({
                  label: title.length > LONG ? `${title.slice(0, LONG).trimEnd()}…` : title,
                  onSelect: () => void openTalk(id),
                }))}
              />
            )}
            <ModelMenu />
            <ModeMenu />
          </div>
          <button
            type="button"
            className="ask-send"
            aria-label={busy ? 'Stop' : 'Send'}
            data-state={busy ? 'busy' : text.trim() ? 'ready' : undefined}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => (busy ? stop() : send())}
          >
            {busy ? <i /> : <Icon name="send" size={18} weight={2} />}
          </button>
          <Written field={field} text={text || placeholder} on={on && !editing} />
        </motion.div>
      </div>
    </div>
  );
}
