'use client';

import { MotionConfig } from 'motion/react';
import { Suspense, useEffect, useRef, useState } from 'react';
import { Board } from '../board/Board';
import { Dock } from '../board/Dock';
import { Headline } from '../board/Headline';
import { installDissolve } from '../dither/dissolve';
import { showCutText } from '../lib/cut-titles';
import { useSettings } from '../live/hooks';
import { loadKinds } from '../live/kinds';
import { isInside, session, start } from '../live/session';
import { warmViews } from '../open/views';
import { arrival, watchArrival } from '../sign-in/arrival';
import { startAddress } from '../state/address';
import { shownOn, useBoards } from '../state/pages';
import { calm, openView, ui, useUi, watchColumns } from '../state/ui';
import { later, whenIdle } from '../ui/later';
import { widgetOf } from '../widgets/registry';
import { Glow } from './Glow';
import { Shade } from './Shade';

const SignIn = later(() => import('../sign-in/SignIn'));
const Enter = later(() => import('../sign-in/Enter'));
const Agent = later(() => import('../sign-in/Agent'));
const NewAddress = later(() => import('../sign-in/NewAddress'));
const Setup = later(() => import('../setup/Setup'));
const Offline = later(() => import('../sign-in/Offline'));
const Ask = later(() => import('../assistant/Ask'));
const Sheet = later<object>(() => import('../open/Sheet').then(({ Sheet }) => ({ default: Sheet })));

let begun = false;
function begin() {
  if (begun) return;
  begun = true;
  installDissolve();
  watchArrival();
  void start();
}

function useSteps() {
  useEffect(() => {
    const more = () =>
      document.documentElement.toggleAttribute(
        'data-more',
        document.documentElement.scrollHeight - innerHeight - scrollY > 10,
      );
    const watch = new ResizeObserver(more);
    watch.observe(document.body);
    addEventListener('scroll', more, { passive: true });
    addEventListener('resize', more);
    const stop = watchColumns();
    return () => {
      removeEventListener('scroll', more);
      removeEventListener('resize', more);
      watch.disconnect();
      stop();
    };
  }, []);
}
const keys = (event: KeyboardEvent) => {
  if (event.key === 'k' && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    ui.set(calm);
    openView({ name: 'search' }, 'search');
  }
  if (
    event.key === 'Escape' &&
    !event.defaultPrevented &&
    !document.querySelector('[data-radix-popper-content-wrapper], .sheet')
  )
    ui.set((now) =>
      now.panel || now.selected ? { panel: null, selected: null } : now.editing ? { editing: false } : {},
    );
};

function Windows() {
  const open = useUi((now) => now.open !== null);
  const used = useRef(false);
  used.current ||= open;
  return (
    used.current && (
      <Suspense fallback={null}>
        <Sheet />
      </Suspense>
    )
  );
}

function Home() {
  const editing = useUi((now) => now.editing);
  const boards = useBoards();
  const assistant = useSettings().assistant.on;
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const stop = startAddress();
    const stopCut = showCutText();
    addEventListener('keydown', keys);
    const board = boards.find((one) => one.id === ui.get().page) ?? boards[0];
    const faces = board
      ? shownOn(board, ui.get().cols).flatMap((widget) => widgetOf(widget.kind, widget.source)?.Face.load() ?? [])
      : [];
    const show = () => {
      setReady(true);
      whenIdle(() => {
        void Sheet.load().catch(() => {});
        warmViews();
      });
    };
    Promise.all([...faces, assistant ? Ask.load() : null, loadKinds(), document.fonts.ready]).then(show, show);
    return () => {
      stop();
      stopCut();
      removeEventListener('keydown', keys);
    };
  }, []);
  return (
    <>
      <main
        className={`page${editing ? ' editing' : ''}${ready ? ' ready' : ''}`}
        onClick={(event) => editing && event.currentTarget.contains(event.target as Node) && ui.set({ selected: null })}
      >
        {ready && (
          <div className="block">
            <Headline />
            {assistant && (
              <Suspense fallback={<div className="ask" />}>
                <Ask />
              </Suspense>
            )}
            <Board />
          </div>
        )}
      </main>
      <Shade />
      {ready && <Dock />}
      <Windows />
    </>
  );
}

export default function Site() {
  const boot = session.use((now) => now.boot);
  const failed = session.use((now) => now.failed);
  const way = arrival.use(({ now }) => now.way);
  const first = useRef(true);
  if (first.current) {
    first.current = false;
    begin();
  }
  useSteps();
  return (
    <MotionConfig reducedMotion="user">
      <Glow />
      {boot && boot.state !== 'claim' && way === 'enter' ? (
        <Enter />
      ) : isInside(boot) && way === 'agent' ? (
        <Agent />
      ) : isInside(boot) && boot.state === 'ready' ? (
        <Home key={boot.me.id} />
      ) : boot?.state === 'login' ? (
        <SignIn />
      ) : boot?.state === 'address' ? (
        <NewAddress />
      ) : boot ? (
        <Setup />
      ) : failed ? (
        <Offline />
      ) : null}
    </MotionConfig>
  );
}
