import { useEffect, useRef, useState } from 'react';
import { Working } from '../dither/busy';
import { still } from '../dither/engine';
import { faultOf, run } from '../live/call';
import { useInside } from '../live/session';
import { serverNow } from '../live/time';
import { Copy } from '../ui/copy';
import { Icon } from '../ui/icon';
import { Light, useGlow } from '../ui/light';
import { AppMark } from '../ui/logo';
import { HeadLight, Path, type Stop } from '../ui/shining';
import { book, load, welcome } from './accounts';
import { type Agent, agents, onArrival } from './agents';
import { cardLook, Levels } from './Levels';
import { type Seat, see } from './seat';

const EVERY = 2000;
const CHEER = 1900;
const byBrowser: Stop[] = [
  { icon: 'terminal', name: 'Command run' },
  { icon: 'finger', name: 'Signed in' },
  { icon: 'check', name: 'Connected' },
];
const byToken: Stop[] = [
  { icon: 'key', name: 'Token created' },
  { icon: 'terminal', name: 'Command run' },
  { icon: 'check', name: 'Connected' },
];
const waits = ['Waiting for the command…', 'Waiting for the sign-in…', 'Waiting for the connection…', 'Connected'];
interface Progress {
  at: number;
  since: number;
  account?: string;
  token?: string;
}

export function Connect({ onDone }: { onDone: (id: string) => void }) {
  const secure = useInside((boot) => boot.secure, false);
  const base = useInside((boot) => boot.base, '');
  const signsIn = secure && !base;
  const address = `${location.origin}${base}/mcp`;
  const [pick, setPick] = useState<Agent>(agents[0]!);
  const [seat, setSeat] = useState<Seat>({ level: 'read', marks: {}, apps: null });
  const [progress, setProgress] = useState<Progress | null>(null);
  const [fault, setFault] = useState('');
  const look = useGlow(cardLook);
  const list = book.use((now) => now.list);
  const known = useRef(new Set(list?.map(({ id }) => id)));
  const other = pick.id === 'other';
  const at = progress?.at ?? -1;
  const done = at === 3;
  const move = (next: Partial<Progress>) =>
    setProgress((now) => (now ? { ...now, ...next, at: Math.max(now.at, next.at ?? 0) } : now));

  useEffect(() => {
    if (!progress || done) return;
    const timer = setInterval(() => void load(), EVERY);
    return () => clearInterval(timer);
  }, [progress !== null, done]);
  useEffect(() => (signsIn ? onArrival(() => move({ at: 1 })) : undefined), [signsIn]);
  const own =
    progress &&
    list?.find(
      ({ id, kind, added }) =>
        kind === 'agent' &&
        (progress.account ? id === progress.account : !known.current.has(id) && added >= progress.since),
    );
  useEffect(() => {
    if (own) move({ account: own.id, at: own.seen === null ? (signsIn ? 2 : 1) : 3 });
  }, [own?.id, own?.seen]);
  useEffect(() => {
    const id = progress?.account;
    if (!done || !id) return;
    const timer = setTimeout(() => onDone(id), still() ? 200 : CHEER);
    return () => clearTimeout(timer);
  }, [done]);

  const expect = (level: string) =>
    run('access.expect', { client: pick.id, ...seat, level }).then(
      () => setFault(''),
      (error) => setFault(faultOf(error)),
    );
  const choose = (next: Agent) => {
    if (next.id === pick.id) return;
    setPick(next);
    setProgress(null);
    setFault('');
  };
  const start = () => {
    if (!signsIn) return;
    void expect(seat.level);
    if (!progress) setProgress({ at: 0, since: serverNow() - 1000 });
  };
  const makeToken = async () => {
    try {
      const { account, token } = await run('access.agent', {
        name: other ? 'New agent' : pick.name,
        client: pick.id,
        ...seat,
      });
      welcome(account);
      setFault('');
      setProgress({ at: 1, since: account.added, account: account.id, token });
    } catch (error) {
      setFault(faultOf(error));
    }
  };
  const lines = pick.commands(address, signsIn ? null : (progress?.token ?? null));
  const ready = signsIn || Boolean(progress?.token);
  const wait = signsIn ? waits[at] : at === 1 ? waits[0] : waits[at];
  return (
    <article className="up-pane">
      <div className="up-scroll acc">
        <header className="up-head">
          <HeadLight done={done} />
          {pick.logo ? (
            <AppMark name={pick.logo} label={pick.name} size={54} />
          ) : (
            <span className="acc-plus large">
              <Icon name="code" size={24} />
            </span>
          )}
          <span className="text">
            <h3 className="cut">{other ? 'Other agent' : pick.name}</h3>
            <span>Connects over MCP</span>
          </span>
        </header>
        <div className="acc-agents" role="radiogroup" aria-label="Agent">
          {agents.map((agent) => (
            <button
              key={agent.id}
              type="button"
              role="radio"
              aria-checked={agent.id === pick.id}
              onClick={() => choose(agent)}
            >
              <Light on={agent.id === pick.id} look={look} />
              {agent.logo ? (
                <AppMark name={agent.logo} label={agent.name} size={32} />
              ) : (
                <span className="acc-plus">
                  <Icon name="code" size={18} />
                </span>
              )}
              <b>{agent.name}</b>
            </button>
          ))}
        </div>
        <Levels
          seen={see('connect', 'agent', seat)}
          onPick={(level) => {
            setSeat((now) => ({ ...now, level, marks: {} }));
            if (progress && signsIn) void expect(level);
          }}
        />
        {ready ? (
          <section className="file acc-run">
            <div className="file-head">
              <Icon name={other ? 'link' : 'terminal'} size={16} />
              <b>{other ? 'MCP server URL' : 'Run in a terminal'}</b>
              <span className="cut">{signsIn ? '' : 'The token is shown once'}</span>
            </div>
            <pre>
              {lines.map((line) => (
                <code key={line}>{line}</code>
              ))}
            </pre>
          </section>
        ) : (
          <p className="acc-plain">
            <Icon name="key" size={16} />
            Signing in with the browser needs an https address. The agent uses a token instead.
          </p>
        )}
        <div className="acc-path">
          <Path stops={signsIn ? byBrowser : byToken} at={at} done={done} cheer={done} />
        </div>
      </div>
      <footer className="up-foot">
        {ready ? (
          <Copy
            key={pick.id}
            main={!progress || !signsIn}
            label={other ? 'Copy URL' : 'Copy command'}
            text={lines.join('\n')}
            onCopied={start}
          />
        ) : (
          <button type="button" className="act main" onClick={makeToken}>
            Create token
          </button>
        )}
        {fault ? (
          <span className="up-takes bad" role="alert">
            {fault}
          </span>
        ) : (
          progress && (
            <span className="acc-wait" role="status">
              <span className="app-card" style={{ width: 30 }}>
                {done ? <Icon name="check" size={16} className="good" /> : <Working />}
              </span>
              {wait}
            </span>
          )
        )}
      </footer>
    </article>
  );
}
