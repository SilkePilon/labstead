import { baseOf } from '@labstead/protocol/reading';
import { type KeyboardEvent, type ReactNode, useLayoutEffect, useMemo, useState } from 'react';
import { Area } from '../dither/charts';
import { installEdges } from '../dither/edge';
import { type Shape, type Tank, Tanks, useRise } from '../dither/tanks';
import { type Format, useFormat } from '../format';
import { useItems, useMay } from '../live/hooks';
import { type AnyItem, actionsFor, can, type ItemOf, isPlain, kindOf } from '../live/kinds';
import { useKnownOf, type Values } from '../live/series';
import { pushView } from '../state/ui';
import { toneOf } from '../ui/mark';
import { More, MoreAction, MoreItem } from '../ui/more';
import './parts.css';

type Part = ItemOf<'part'>;
type Volume = ItemOf<'volume'>;
const MOST = 14;
const GAP = 5;
const LEAST = 4;
const widths = { box: [44, 26, 16], can: [34, 26, 18] } as const;

interface Shown extends Tank {
  name: string;
  facts: readonly [value: string, note?: string][];
  open: () => void;
}

function Shelf({
  title,
  note,
  aside,
  fault,
  facts,
  tanks,
  shape,
  grown,
  menu,
  graph,
}: {
  title: string;
  note: string;
  aside: string;
  fault?: string;
  facts: readonly [value: string, note?: string][];
  tanks: readonly Shown[];
  shape: Shape;
  grown: number;
  menu?: ReactNode;
  graph?: Values;
}) {
  const [over, setOver] = useState<string | null>(null);
  useLayoutEffect(installEdges, []);
  const seen = tanks.slice(0, MOST);
  const wide = widths[shape][seen.length === 1 ? 0 : seen.length <= 8 ? 1 : 2];
  const one = tanks.length > 1 ? seen.find(({ key }) => key === over) : undefined;
  const [first, ...rest] = one?.facts ?? facts;
  const turn = (event: KeyboardEvent<HTMLElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    const all = [...event.currentTarget.querySelectorAll<HTMLElement>('button')];
    const at = all.indexOf(document.activeElement as HTMLElement);
    if (!step || at < 0) return;
    event.preventDefault();
    all[(at + step + all.length) % all.length]!.focus();
  };
  return (
    <div className="crate" data-bad={fault ? true : undefined}>
      <button
        type="button"
        className="crate-open"
        aria-label={title}
        onClick={tanks[0]!.open}
        tabIndex={graph ? 0 : -1}
      />
      <div className="crate-head">
        <b className="cut">{title}</b>
        <span className="cut tab">{one?.name || aside}</span>
        {menu}
      </div>
      <p className={`crate-note cut${fault ? ' bad' : ''}`}>{fault ?? note}</p>
      <div className="crate-foot">
        <p className="crate-facts tab">
          {first && (
            <b>
              {first[0]}
              {first[1] && <small> {first[1]}</small>}
            </b>
          )}
          {!first && shape === 'can' && <span>Size not measured</span>}
          {rest.map(([value, more]) => (
            <span key={more ?? value}>
              {value}
              {more && ` ${more}`}
            </span>
          ))}
        </p>
        {graph ? (
          <Area values={graph} className="crate-graph" />
        ) : (
          /* biome-ignore lint/a11y/useSemanticElements: these are buttons beside each other, not a form */
          <div className="tanks" role="group" aria-label={aside} data-shape={shape} onKeyDown={turn}>
            <Tanks tanks={seen} shape={shape} wide={wide} gap={GAP} hover={over} grown={grown} />
            {seen.map(({ key, name, facts: own, open }, i) => (
              <button
                key={key}
                type="button"
                style={{ width: wide }}
                tabIndex={i ? -1 : 0}
                aria-label={`${name || title}, ${own.map((fact) => fact.filter(Boolean).join(' ')).join(', ')}`}
                onPointerEnter={() => setOver(key)}
                onPointerLeave={() => setOver(null)}
                onFocus={() => setOver(key)}
                onBlur={() => setOver(null)}
                onClick={open}
              />
            ))}
            {tanks.length > MOST && <span className="tanks-more tab">+{tanks.length - MOST}</span>}
          </div>
        )}
      </div>
    </div>
  );
}

const sum = (values: readonly (number | undefined)[]) => {
  const known = values.filter((value) => value !== undefined);
  return known.length ? known.reduce((a, b) => a + b, 0) : undefined;
};
const stateOf = (item: Part | Volume): Tank['state'] => {
  const tone = toneOf(item);
  return tone === 'bad' ? 'bad' : tone === 'busy' ? 'busy' : item.state === 'stopped' ? 'off' : 'ok';
};

const loads = (list: readonly Part[], format: Format): [string, string?][] => {
  if (list.every(({ state }) => state !== 'running')) {
    const restarts = sum(list.map((part) => part.restarts));
    return restarts ? [[format.count(restarts), restarts === 1 ? 'restart' : 'restarts']] : [];
  }
  const memory = sum(list.map((part) => part.memory));
  const limit = list.length === 1 ? list[0]!.memoryLimit : undefined;
  const cpu = sum(list.map((part) => part.cpu));
  return [
    ...(memory === undefined
      ? []
      : [[format.memory(memory), limit ? `of ${format.memory(limit)}` : undefined] as [string, string?]]),
    ...(cpu === undefined ? [] : [[format.text(cpu * 100, { type: 'percent' }), 'of a core'] as [string, string]]),
  ];
};

function groupsOf(parts: readonly Part[]): [name: string, list: Part[]][] {
  const named = Map.groupBy(parts, (part) => `${part.image ?? ''} ${baseOf(part.name)}`);
  return [...named.values()]
    .map((list): [string, Part[]] => [
      list.length > 1 || list[0]!.type === 'pod' ? baseOf(list[0]!.name) : list[0]!.name,
      list,
    ])
    .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }));
}

function Menu({ part }: { part: Part }) {
  const may = useMay('shell');
  const actions = actionsFor(part as unknown as AnyItem).filter(isPlain);
  const terminal = may && can(part, 'terminal') && part.state === 'running';
  if (!terminal && !actions.length) return null;
  return (
    <More label={`Actions for ${part.name}`}>
      {terminal && (
        <MoreItem
          icon="terminal"
          label="Open terminal"
          run={() => pushView({ name: 'terminal', id: `part/${part.id}` })}
        />
      )}
      {actions.map((action) => (
        <MoreAction key={action.id} action={action} on={part} />
      ))}
    </More>
  );
}

export function Parts({ parts }: { parts: readonly Part[] }) {
  const format = useFormat();
  const grown = useRise();
  const machines = useItems('machine').items;
  const groups = useMemo(() => groupsOf(parts), [parts]);
  const nameOf = (id: string | undefined) => machines.find((machine) => machine.id === id)?.name ?? id ?? '';
  const noun = parts.every((part) => part.type === 'pod') ? 'pod' : 'container';
  const states = kindOf('part')?.fields.state?.states;
  const alone = useMemo(
    () => groups.flatMap(([, [first, ...rest]]) => (rest.length || first!.memory === undefined ? [] : [first!.id])),
    [groups],
  );
  const listed = alone.join();
  const targets = useMemo(() => alone.map((id) => ({ kind: 'part', id, field: 'memory' })), [listed]);
  const { values } = useKnownOf(targets);
  const graphOf = (id: string) => {
    const own = values[alone.indexOf(id)] ?? [];
    const known = own.slice(
      own.findIndex((value) => value !== null),
      own.findLastIndex((value) => value !== null) + 1,
    );
    return known.filter((value) => value !== null).length >= LEAST ? known : undefined;
  };
  return (
    <section>
      <h3 className="sub">{noun === 'pod' ? 'Pods' : 'Containers'}</h3>
      <div className="shelves">
        {groups.map(([name, list]) => {
          const [first] = list as [Part];
          const most = Math.max(...list.map(({ memory = 0 }) => memory));
          const broken = list.find((part) => toneOf(part) === 'bad');
          const idle = list.find((part) => part.state !== 'running');
          const image = first.image?.split('/').slice(-2).join('/');
          const note = [image, first.version && !image?.includes(':') ? first.version : ''].filter(Boolean).join(' ');
          return (
            <Shelf
              key={first.id}
              title={name}
              note={idle && !broken ? (states?.[idle.state]?.label ?? idle.state) : note}
              fault={broken && (broken.problem?.split(': ')[0] ?? states?.[broken.state]?.label ?? broken.state)}
              aside={list.length > 1 ? format.plural(list.length, noun) : nameOf(first.machine)}
              facts={loads(list, format)}
              shape="box"
              grown={grown}
              graph={list.length === 1 && first.state === 'running' ? graphOf(first.id) : undefined}
              menu={list.length === 1 ? <Menu part={first} /> : undefined}
              tanks={list.map((part) => ({
                key: part.id,
                name: nameOf(part.machine) || part.name,
                facts: loads([part], format),
                state: stateOf(part),
                level:
                  part.memory === undefined
                    ? undefined
                    : part.memory / (part.memoryLimit || Math.max(most * 1.25, part.memory)),
                open: () => pushView({ name: 'part', id: part.id }),
              }))}
            />
          );
        })}
      </div>
    </section>
  );
}

const sizes = (volume: Volume, format: Format): [string, string?][] => {
  const filled = volume.used ?? volume.taken;
  if (filled !== undefined)
    return [[format.bytes(filled), volume.size ? `of ${format.bytes(volume.size)}` : undefined]];
  return volume.size ? [[format.bytes(volume.size)]] : [];
};
const places = (volume: Volume & { machine?: string }) => volume.machine;

export function Volumes({ volumes }: { volumes: readonly Volume[] }) {
  const format = useFormat();
  const grown = useRise();
  const machines = useItems('machine').items;
  const nameOf = (id: string | undefined) => machines.find((machine) => machine.id === id)?.name ?? id ?? '';
  const types = kindOf('volume')?.fields.type?.choices;
  const groups = useMemo(
    () =>
      [...Map.groupBy(volumes, ({ name, type, path }) => `${name} ${type} ${path}`).values()].sort((a, b) =>
        a[0]!.name.localeCompare(b[0]!.name, 'en', { numeric: true }),
      ),
    [volumes],
  );
  return (
    <section>
      <h3 className="sub">Volumes</h3>
      <div className="shelves">
        {groups.map((list) => {
          const [first] = list as [Volume];
          const broken = list.find((volume) => toneOf(volume) === 'bad');
          const filled = first.used ?? first.taken;
          const level = filled !== undefined && first.size ? filled / first.size : undefined;
          const wanted = first.wantedCopies ?? first.copies ?? 1;
          const copies = first.copies ?? wanted;
          const copied = `${copies < wanted ? `${copies} of ${wanted}` : copies} ${wanted === 1 ? 'copy' : 'copies'}`;
          const open = (volume: Volume) => () => pushView({ name: 'volume', id: volume.id });
          const tanks =
            list.length > 1
              ? list.map((volume): Shown => {
                  const own = volume.used ?? volume.taken;
                  return {
                    key: volume.id,
                    name: nameOf(places(volume)),
                    facts: sizes(volume, format),
                    state: stateOf(volume),
                    level: own !== undefined && volume.size ? own / volume.size : undefined,
                    open: open(volume),
                  };
                })
              : Array.from({ length: wanted }, (_, i): Shown => {
                  const missing = i >= (first.copies ?? wanted);
                  return {
                    key: `${first.id} ${i}`,
                    name: '',
                    facts: sizes(first, format),
                    state: missing ? 'bad' : stateOf(first),
                    level,
                    open: open(first),
                  };
                });
          return (
            <Shelf
              key={first.id}
              title={first.name}
              note={[types?.[first.type ?? 'volume'] ?? 'Volume', first.path].filter(Boolean).join(' ')}
              fault={broken && (broken.problem ?? 'Failed')}
              aside={
                list.length > 1
                  ? format.plural(list.length, 'machine')
                  : first.wantedCopies !== undefined || first.copies !== undefined
                    ? copied
                    : nameOf(places(first))
              }
              facts={list.length > 1 ? [] : sizes(first, format)}
              shape="can"
              grown={grown}
              tanks={tanks}
            />
          );
        })}
      </div>
    </section>
  );
}
