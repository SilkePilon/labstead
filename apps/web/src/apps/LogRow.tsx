import type { Pair } from '@labstead/protocol/reading';
import { memo, type ReactNode, useEffect, useRef, useState } from 'react';
import type { Format } from '../format';
import { copyText } from '../ui/copy';
import { Icon } from '../ui/icon';
import { type Row, sourceOf, valuesIn } from './log-line';

const SLOW = 300;
const MINUTE = 60_000;
const MOST_PAIRS = 3;
const MOST_VALUES = 6;
const COPIED = 2200;
const tells = ([name, value]: Pair) => !/^(?:0|false|-|none)$/i.test(value) && !/status_?source$/i.test(name);
const words = { error: 'Error', warn: 'Warning', info: '', debug: 'Debug' };

export function Lit({ text, find }: { text: string; find: string }) {
  const needle = find.trim().toLowerCase();
  if (!needle) return text;
  const low = text.toLowerCase();
  const parts: ReactNode[] = [];
  let at = 0;
  for (let i = low.indexOf(needle); i >= 0; i = low.indexOf(needle, at)) {
    parts.push(text.slice(at, i), <mark key={i}>{text.slice(i, i + needle.length)}</mark>);
    at = i + needle.length;
  }
  return (
    <>
      {parts}
      {text.slice(at)}
    </>
  );
}

function Copy({ text }: { text: string }) {
  const [state, setState] = useState<'done' | 'failed' | null>(null);
  useEffect(() => {
    if (!state) return;
    const timer = setTimeout(() => setState(null), COPIED);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <button type="button" onClick={async () => setState((await copyText(text)) ? 'done' : 'failed')}>
      <Icon name={state === 'done' ? 'check' : 'copy'} size={14} />
      {state === 'done' ? 'Copied' : state === 'failed' ? 'Copy failed' : 'Copy'}
    </button>
  );
}

export interface RowActions {
  only(kin: string): void;
  hide(kin: string): void;
  apart(keys: number[]): void;
}

function Details({ row, find, format, act }: { row: Row; find: string; format: Format; act: RowActions }) {
  const { all, one, kin } = row;
  const last = all.at(-1)!;
  const values = valuesIn(row);
  const many = all.length > 1;
  const source = one.source && !values.some(([name]) => name === 'source') ? one.source : undefined;
  return (
    <div className="log-facts">
      {many && (
        <p className="log-span tab">
          {format.count(all.length)} lines, {format.seconds(row.time)} to {format.seconds(last.time)}
        </p>
      )}
      {last.one.rest && (
        <pre>
          <Lit text={last.one.rest} find={find} />
        </pre>
      )}
      {(source || row.from || values.length > 0) && (
        <dl>
          {source && (
            <>
              <dt>Source</dt>
              <dd>{source}</dd>
            </>
          )}
          {row.from && (
            <>
              <dt>Part</dt>
              <dd>{row.from}</dd>
            </>
          )}
          {values.map(([name, list]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>
                <Lit text={list.slice(0, MOST_VALUES).join(', ')} find={find} />
                {list.length > MOST_VALUES && <span> and {format.count(list.length - MOST_VALUES)} more</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <div className="log-acts">
        <Copy text={last.lines.map(({ text }) => text).join('\n')} />
        {many && (
          <button type="button" onClick={() => act.apart(all.map(({ key }) => key))}>
            <Icon name="lines" size={14} /> Show all lines
          </button>
        )}
        <button type="button" onClick={() => act.only(kin)}>
          <Icon name="filter" size={14} /> Only similar lines
        </button>
        <button type="button" onClick={() => act.hide(kin)}>
          <Icon name="close" size={14} /> Hide similar lines
        </button>
      </div>
    </div>
  );
}

export const LogRow = memo(function LogRow({
  row,
  find,
  part,
  same,
  hot,
  raw,
  format,
  act,
}: {
  row: Row;
  find: string;
  part?: string;
  same?: boolean;
  hot: boolean;
  raw?: boolean;
  format: Format;
  act: RowActions;
}) {
  const [open, setOpen] = useState(false);
  const place = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (open) place.current!.scrollIntoView({ block: 'nearest' });
  }, [open]);
  const { one, all, level, time, lines } = row;
  const { call, message, error } = all.at(-1)!.one;
  const needle = find.trim().toLowerCase();
  const seen = `${message} ${error ?? ''} ${call?.path ?? ''}`.toLowerCase();
  const inside = Boolean(needle) && !seen.includes(needle) && !part?.toLowerCase().includes(needle);
  const whole = !raw && (open || inside);
  const isBare = !call && !message && !error;
  const pairs = isBare ? one.pairs : all.length > 1 ? [] : one.pairs.filter(tells).slice(0, MOST_PAIRS);
  const below = lines.length - 1 + (one.rest ? one.rest.split('\n').length - (lines.length - 1) : 0);
  const turn = () => {
    if (!raw && !getSelection()?.toString()) setOpen(!open);
  };
  return (
    <li ref={place} className={level} data-key={row.key} data-hot={hot || undefined} data-open={whole || undefined}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the time is the button for the keyboard */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the time is the button for the keyboard */}
      <div className="log-line" onClick={turn}>
        <button
          type="button"
          className="log-at tab"
          title={format.date(time)}
          aria-expanded={whole}
          disabled={raw}
          onClick={(event) => {
            event.stopPropagation();
            setOpen(!open);
          }}
        >
          {words[level] && <span className="unseen">{words[level]} </span>}
          {format.seconds(time)}
        </button>
        {part !== undefined && (
          <span className="log-part cut" title={row.from} data-same={same || undefined}>
            <Lit text={part} find={find} />
          </span>
        )}
        {raw ? (
          <code className="log-raw">
            <Lit text={lines.map(({ text }) => text).join('\n')} find={find} />
          </code>
        ) : (
          <span className="log-body">
            <span className="log-say">
              {call && (
                <>
                  <i>{call.verb}</i> <Lit text={call.path} find={find} />{' '}
                </>
              )}
              {message && <Lit text={message} find={find} />}
              {error && (
                <span className="log-why">
                  {' '}
                  <Lit text={error} find={find} />
                </span>
              )}
              {isBare && !pairs.length && <Lit text={row.text} find={find} />}
            </span>
            {!whole && (pairs.length > 0 || (one.source && !call)) && (
              <span className="log-pairs" aria-hidden={!isBare}>
                {pairs.map(([name, value]) => (
                  <span key={name}>
                    {name} <b>{value}</b>
                  </span>
                ))}
                {!pairs.length && one.source && <span>{sourceOf(one.source)}</span>}
              </span>
            )}
          </span>
        )}
        {!raw && (
          <span className="log-side tab">
            {!whole && below > 0 && <span>{format.plural(below, 'more line')}</span>}
            {all.at(-1)!.time - time >= MINUTE && (
              <span className="log-until">until {format.clock(all.at(-1)!.time)}</span>
            )}
            {call?.ms !== undefined && (
              <span className={call.ms > SLOW ? 'slow' : ''}>{call.ms < 10 ? call.ms : Math.round(call.ms)} ms</span>
            )}
            {call?.code !== undefined && (
              <span className={call.code >= 500 ? 'bad' : call.code >= 400 ? 'slow' : ''}>{call.code}</span>
            )}
            {all.length > 1 && <b>{format.count(all.length)}×</b>}
          </span>
        )}
      </div>
      {whole && <Details row={row} find={find} format={format} act={act} />}
    </li>
  );
});
