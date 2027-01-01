import type { LogEntry, WhoKind } from '@labstead/protocol';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DropdownMenu } from '../components/arc/dropdown-menu/dropdown-menu';
import { type Format, useFormat } from '../format';
import { faultOf, run } from '../live/call';
import { useMay, useSettings } from '../live/hooks';
import { Locked } from '../settings/Locked';
import { pushView, type View } from '../state/ui';
import { Act } from '../ui/act';
import { Icon, type IconName } from '../ui/icon';
import { Find, Tabs } from '../ui/tabs';
import { Frame } from './Sheet';
import { isView } from './views';
import '../access/log.css';

const PAGE = 100;
const DEEP = 1000;
type Kind = 'all' | WhoKind;
const kinds: [Kind, string][] = [
  ['all', 'All'],
  ['user', 'Users'],
  ['assistant', 'Assistant'],
  ['agent', 'Agents'],
  ['automation', 'Automatic'],
];
const icons: Record<WhoKind, IconName> = { user: 'user', assistant: 'ai', agent: 'code', automation: 'clock' };
const results: Record<LogEntry['result'], { label: string; tone?: 'bad' | 'look' }> = {
  done: { label: '' },
  failed: { label: 'Failed', tone: 'bad' },
  blocked: { label: 'Blocked', tone: 'look' },
  waiting: { label: 'Pending approval', tone: 'look' },
  declined: { label: 'Declined' },
};
const nameOf = ({ what, on }: LogEntry) => (on && !what.toLowerCase().includes(on.name.toLowerCase()) ? on.name : '');
const textOf = (entry: LogEntry) =>
  `${entry.what} ${nameOf(entry)} ${entry.who.name} ${entry.note ?? ''} ${results[entry.result].label}`.toLowerCase();

function useLog(who: string | null) {
  const [entries, setEntries] = useState<readonly LogEntry[] | null>(null);
  const [end, setEnd] = useState(false);
  const [fault, setFault] = useState('');
  const turn = useRef(0);
  const read = (before?: number) => run('access.log', { limit: PAGE, ...(before && { before }), ...(who && { who }) });
  useEffect(() => {
    const own = ++turn.current;
    setEntries(null);
    setEnd(false);
    read().then(
      (list) => {
        if (own !== turn.current) return;
        setEntries(list);
        setEnd(list.length < PAGE);
      },
      (error) => own === turn.current && setFault(faultOf(error)),
    );
  }, [who]);
  const more = async () => {
    const own = turn.current;
    const list = await read(entries?.at(-1)?.time);
    if (own !== turn.current) return;
    setEntries((now) => [...(now ?? []), ...list]);
    setEnd(list.length < PAGE);
  };
  return { entries, end, fault, more };
}

function Row({ entry, format }: { entry: LogEntry; format: Format }) {
  const { who, on, result, note, time } = entry;
  const { label, tone } = results[result];
  const view = on && { name: on.kind, id: on.id };
  const body = (
    <>
      <span className="log-time tab">{format.clock(time)}</span>
      <span className="lit-icon">
        <Icon name={icons[who.kind]} size={15} />
      </span>
      <span className="text">
        <b className="cut">
          {entry.what} <span>{nameOf(entry)}</span>
        </b>
        <span className="cut">
          {note ? `${who.name}, ${note.replace(/^(From|With|By)\b/, (word) => word.toLowerCase())}` : who.name}
        </span>
      </span>
      {label && <span className={`log-result${tone ? ` ${tone}` : ''}`}>{label}</span>}
    </>
  );
  return (
    <li>
      {view && isView(view) ? (
        <button type="button" className="log-row" onClick={() => pushView(view)}>
          {body}
        </button>
      ) : (
        <div className="log-row">{body}</div>
      )}
    </li>
  );
}

function Entries() {
  const format = useFormat();
  const { on } = useSettings().assistant;
  const [kind, setKind] = useState<Kind>('all');
  const [text, setText] = useState('');
  const [who, setWho] = useState<{ id: string; name: string } | null>(null);
  const people = useRef(new Map<string, string>());
  const { entries, end, fault, more } = useLog(who?.id ?? null);
  for (const entry of entries ?? []) people.current.set(entry.who.id, entry.who.name);
  const wanted = text.trim().toLowerCase();
  const shown = useMemo(
    () =>
      (entries ?? []).filter(
        (entry) => (kind === 'all' || entry.who.kind === kind) && (!wanted || textOf(entry).includes(wanted)),
      ),
    [entries, kind, wanted],
  );
  const filtered = kind !== 'all' || wanted !== '';
  const short = filtered && shown.length < 12 && !end && (entries?.length ?? 0) < DEEP;
  useEffect(() => {
    if (entries && short) void more().catch(() => {});
  }, [entries?.length, short]);
  const days = new Map<string, LogEntry[]>();
  for (const entry of shown) {
    const day = format.dayKey(entry.time);
    days.set(day, [...(days.get(day) ?? []), entry]);
  }
  const offered = kinds.filter(([id]) => on || (id !== 'assistant' && id !== 'agent'));
  return (
    <Frame
      lead={<Icon name="history" size={18} />}
      title="Log"
      note="Kept for one year"
      loading={!entries && !fault}
      className="log-body"
      bar={
        <div className="log-bar">
          <Tabs
            label="Who"
            options={offered.map(([value, label]) => ({ value, label }))}
            value={kind}
            onValueChange={(next) => setKind(next as Kind)}
          />
          <span className="log-find">
            <DropdownMenu
              label={who?.name ?? 'Everyone'}
              icon={<Icon name="filter" size={15} />}
              items={[
                {
                  label: 'Everyone',
                  icon: <Icon name={who ? 'people' : 'check'} />,
                  onSelect: () => setWho(null),
                },
                ...[...people.current].map(([id, name]) => ({
                  label: name,
                  icon: <Icon name={who?.id === id ? 'check' : 'user'} />,
                  onSelect: () => setWho({ id, name }),
                })),
              ]}
            />
            <Find label="Search" value={text} onValueChange={setText} />
          </span>
        </div>
      }
    >
      {fault && <p className="none">{fault}</p>}
      {[...days.values()].map((list) => (
        <section key={format.dayKey(list[0]!.time)}>
          <h3 className="sub">{format.day(list[0]!.time)}</h3>
          <ul className="log">
            {list.map((entry) => (
              <Row key={entry.id} entry={entry} format={format} />
            ))}
          </ul>
        </section>
      ))}
      {entries && !shown.length && !short && (
        <p className="none">{wanted ? `No results for “${text.trim()}”` : 'Nothing in the log'}</p>
      )}
      {entries && !end && !short && (
        <p className="log-more">
          <Act id={`log-${entries.length}-${who?.id ?? ''}`} label="Show older entries" start={more} />
        </p>
      )}
    </Frame>
  );
}

export default function Log(_: View) {
  return useMay('access') ? (
    <Entries />
  ) : (
    <Frame lead={<Icon name="history" size={18} />} title="Log">
      <Locked>The log needs the permission “Manage access”.</Locked>
    </Frame>
  );
}
