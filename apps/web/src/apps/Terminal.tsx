import type { Trouble } from '@labstead/protocol';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal as Screen } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../components/arc/button/button';
import { at } from '../live/base';
import { useEvery, useItems, useMe } from '../live/hooks';
import { type AnyItem, can } from '../live/kinds';
import { useInside } from '../live/session';
import { Frame } from '../open/Sheet';
import { tintNow } from '../state/look';
import type { View } from '../state/ui';
import { copyText } from '../ui/copy';
import { Icon } from '../ui/icon';
import { ItemMark } from '../ui/mark';
import { Tabs } from '../ui/tabs';

const COLORS = {
  background: '#0e0f10',
  foreground: '#e2e4e6',
  cursorAccent: '#0e0f10',
  black: '#2b2f31',
  red: '#ee7780',
  green: '#7fd6a4',
  yellow: '#e5a95e',
  blue: '#8fb4f5',
  magenta: '#c3a9f4',
  cyan: '#86cfdc',
  white: '#d5d9de',
  brightBlack: '#6c7174',
  brightRed: '#f5a3aa',
  brightGreen: '#a9e6c2',
  brightYellow: '#f5d09b',
  brightBlue: '#b7cffb',
  brightMagenta: '#dbcaf9',
  brightCyan: '#b0e3ec',
  brightWhite: '#ffffff',
};
const BLOCKED =
  'The connection could not be opened. If a reverse proxy is in front of this site, allow WebSocket connections to /api/terminal.';
type State = 'opening' | 'open' | 'closed' | 'failed';

const queryOf = (item: AnyItem, cols: number, rows: number) =>
  new URLSearchParams({ kind: item.kind, id: item.id, cols: String(cols), rows: String(rows) });
async function whyOf(query: URLSearchParams) {
  const answer = await fetch(at(`/api/terminal?${query}`)).catch(() => null);
  if (!answer) return 'No connection to the server';
  const trouble = (await answer.json().catch(() => ({}))) as Partial<Trouble>;
  return trouble.code === 'websocket' ? BLOCKED : (trouble.message ?? BLOCKED);
}

function Shell({ item }: { item: AnyItem }) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<State>('opening');
  const [note, setNote] = useState('');
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    const node = host.current!;
    setState('opening');
    setNote('');
    const mono = getComputedStyle(node).getPropertyValue('--mono') || 'monospace';
    const tint = tintNow();
    const screen = new Screen({
      fontFamily: mono,
      fontSize: 13,
      lineHeight: 1.15,
      cursorBlink: true,
      cursorStyle: 'bar',
      scrollback: 5000,
      allowProposedApi: false,
      theme: { ...COLORS, cursor: tint, selectionBackground: `${tint}44` },
    });
    const fit = new FitAddon();
    screen.loadAddon(fit);
    screen.open(node);
    fit.fit();
    const query = queryOf(item, screen.cols, screen.rows);
    const url = new URL(at(`/api/terminal?${query}`), location.href);
    url.protocol = url.protocol.replace('http', 'ws');
    const socket = new WebSocket(url);
    socket.binaryType = 'arraybuffer';
    let opened = false;
    let gone = false;
    const say = (data: object) => socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify(data));
    socket.onopen = () => {
      opened = true;
      setState('open');
      say({ type: 'size', cols: screen.cols, rows: screen.rows });
      screen.focus();
    };
    socket.onmessage = ({ data }) =>
      screen.write(typeof data === 'string' ? data : new Uint8Array(data as ArrayBuffer));
    socket.onclose = ({ code, reason }) => {
      if (gone) return;
      if (opened) {
        setNote(code === 1000 ? 'Session ended' : reason || 'The connection was closed');
        return setState('closed');
      }
      void whyOf(query).then((why) => {
        if (gone) return;
        setNote(why);
        setState('failed');
      });
    };
    const typed = screen.onData((text) => say({ type: 'text', text }));
    const sized = screen.onResize(({ cols, rows }) => say({ type: 'size', cols, rows }));
    screen.attachCustomKeyEventHandler((event) => {
      if (event.type !== 'keydown' || !(event.ctrlKey || event.metaKey)) return true;
      const key = event.key.toLowerCase();
      if (key === 'c' && screen.hasSelection() && (event.shiftKey || event.metaKey)) {
        event.preventDefault();
        void copyText(screen.getSelection());
        return false;
      }
      return !(key === 'v' && (event.shiftKey || event.metaKey));
    });
    const watch = new ResizeObserver(() => node.clientWidth && fit.fit());
    watch.observe(node);
    return () => {
      gone = true;
      watch.disconnect();
      typed.dispose();
      sized.dispose();
      socket.close();
      screen.dispose();
    };
  }, [item.kind, item.id, turn]);
  return (
    <div className="shell" data-state={state}>
      <div
        ref={host}
        className="shell-screen"
        onKeyDown={(event) => event.key === 'Escape' && event.stopPropagation()}
      />
      {state !== 'open' && (
        <div className="shell-note" role="status">
          <p>{state === 'opening' ? 'Connecting…' : note}</p>
          {state !== 'opening' && (
            <Button size="sm" variant="secondary" onClick={() => setTurn((n) => n + 1)}>
              Connect again
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export default function TerminalView({ id = '' }: View) {
  const may = useMe()?.can.shell === 'allow';
  const demo = useInside((boot) => boot.demo, false);
  const at = id.indexOf('/');
  const [kind, own] = [id.slice(0, at), id.slice(at + 1)];
  const item = useEvery([kind]).find((one) => one.id === own);
  const parts = (useItems('part').items as readonly unknown[] as AnyItem[]).filter(
    (part) => kind === 'app' && part.app === own && can(part, 'terminal'),
  );
  const choices = parts.length < 2 && item && can(item, 'terminal') ? [item] : parts;
  const [picked, setPicked] = useState('');
  const shown =
    choices.find((one) => one.id === picked) ??
    choices.find((one) => one.state === 'running' || one.state === 'online') ??
    choices[0];
  return (
    <Frame
      className="logs-body"
      lead={item ? <ItemMark item={item} size={42} /> : <Icon name="terminal" size={18} />}
      title="Terminal"
      note={shown && shown.name !== item?.name ? `${item?.name}, ${shown.name}` : item?.name}
      bar={
        choices.length > 1 ? (
          <Tabs
            label="Container"
            options={choices.map((one) => ({ value: one.id, label: one.name }))}
            value={shown?.id ?? ''}
            onValueChange={setPicked}
          />
        ) : undefined
      }
    >
      {demo ? (
        <p className="none">Not available in the demo</p>
      ) : !may ? (
        <p className="none">No permission to open a terminal</p>
      ) : shown ? (
        <Shell key={shown.id} item={shown} />
      ) : (
        <p className="none">No terminal available</p>
      )}
    </Frame>
  );
}
