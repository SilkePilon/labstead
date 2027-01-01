import type { Recipe } from '@labstead/sdk';
import { labelOf } from '@labstead/sdk';
import { readRecipe, targetsOf } from '@labstead/sdk/recipe';
import { useMemo, useState } from 'react';
import { Area, Bars, Dither, Meter, useTone } from '../../dither/charts';
import { type Paint, ramp } from '../../dither/engine';
import { glow } from '../../dither/trouble';
import { useFormat } from '../../format';
import { useItems, useList, useSettings } from '../../live/hooks';
import { type AnyItem, actionsFor, pluginOf, useKinds } from '../../live/kinds';
import { useSeriesOf } from '../../live/series';
import { serverNow } from '../../live/time';
import { openView } from '../../state/ui';
import { ActionAct, Task, Tasks } from '../../ui/act';
import { Icon, isIcon } from '../../ui/icon';
import { Logo } from '../../ui/logo';
import { ItemMark } from '../../ui/mark';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, FootAct, Pair, Under } from '../parts';

const DAY = 86_400_000;
const POINTS = 96;
const MOST = 40;
const plainWord = (text: string) => (/^[A-Z][a-z]/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text);
const tones = { look: '#e5a95e', bad: '#e05a65' };
const kindOfTone = { look: 'warn', bad: 'bad' } as const;

export function AiTag({ size = 24 }: { size?: number }) {
  const tone = useTone();
  const steps = useMemo(() => ramp(tone), [tone]);
  const paint: Paint = (frame) => glow(frame, steps, 0.74, (u, v) => 0.34 + 0.5 * v + 0.12 * u);
  return (
    <span className="ai-tag" style={{ width: size, height: size * 0.72, fontSize: size * 0.46 }} title="AI-generated">
      <Dither paint={paint} className="fill" />
      <b>AI</b>
    </span>
  );
}

export interface DrawnProps {
  id: string;
  recipe: Recipe;
  size: FaceProps['size'];
  mark: React.ReactNode;
  aside?: string;
}
export function Drawn({ id, recipe, size, mark, aside }: DrawnProps) {
  const { kindOf } = useKinds();
  const units = useSettings().units;
  const format = useFormat();
  const [hover, setHover] = useState<number | null>(null);
  const [kindId = '', field = ''] = recipe.reads.split('.');
  const { items, state } = useItems(kindId);
  const kind = kindOf(kindId);
  const tools = { now: serverNow(), units, kindOf: kindOf as never };
  const first = readRecipe(recipe, items as never, tools);
  const past = 'fault' in first ? null : first.source.past;
  const graph = recipe.shows.includes('graph');
  const ids = past
    ? items.slice(0, MOST).map((item) => item.id)
    : graph && !('fault' in first)
      ? targetsOf(recipe, first).slice(0, MOST)
      : [];
  const series = useSeriesOf(
    ids.map((one) => ({ kind: kindId, id: one, field })),
    past ?? DAY,
    POINTS,
  );
  const reading = useMemo(() => {
    if (!past) return first;
    const wide = (series.to - series.from) / (POINTS - 1);
    const points = new Map(
      ids.map((one, i) => [one, (series.values[i] ?? []).map((value, n) => [series.from + n * wide, value] as const)]),
    );
    return readRecipe(recipe, items as never, { ...tools, past: (one) => points.get(one) });
  }, [recipe, items, series, units, past]);

  const small = size === '1x1';
  const note = small ? undefined : aside;
  const silent = () => {
    const info = kind?.fields[field];
    return !small && kind && info && items.length && !recipe.filter
      ? `No ${plainWord(kind.name)} reports ${plainWord(labelOf(field, info as never))}`
      : 'No data';
  };
  const title = recipe.title || 'Untitled';
  if ('fault' in reading || !reading.rows.length || !reading.headline)
    return (
      <Face icon={mark} title={title} aside={note}>
        {state !== 'loading' && (
          <>
            <Big value={'fault' in reading ? '–' : reading.source.way === 'count' ? 0 : '–'} />
            <Under>
              {'fault' in reading
                ? 'No data source'
                : state === 'none'
                  ? 'Not connected'
                  : reading.source.way === 'count'
                    ? (kind?.plural ?? 'No data')
                    : silent()}
            </Under>
          </>
        )}
      </Face>
    );
  const { rows, headline, line, tone } = reading;
  const peak = Math.max(...rows.map((row) => row.value ?? 0), 0.0001);
  const shows =
    size === '2x2' ? ['list'] : small && recipe.shows.includes('list') ? ['number', 'line', 'bars'] : recipe.shows;
  const has = (part: string) => shows.includes(part);
  const itemOf = (one: string) => items.find((item) => item.id === one) as AnyItem | undefined;

  if (has('list')) {
    const count = size === '2x2' ? 7 : 3;
    return (
      <Face icon={mark} title={title} aside={note}>
        <Tasks rows={count} flat className="made-rows">
          {rows.slice(0, count).map((row) => {
            const item = itemOf(row.id);
            return (
              <Task
                key={row.id}
                go={() => openView({ name: row.kind, id: row.id }, `${id}/${row.id}`)}
                lead={item ? <ItemMark item={item} size={28} from={`${id}/${row.id}`} /> : null}
                title={row.name}
                side={
                  <span className="going limit">
                    {row.value !== null && reading.source.way !== 'count' && (
                      <Meter value={row.value / peak} rows={3} tone={row.tone && tones[row.tone]} />
                    )}
                    <b className={row.tone === 'look' ? 'warn-text' : row.tone === 'bad' ? 'bad' : ''}>
                      {format.join([row.says.value, row.says.unit])}
                    </b>
                  </span>
                }
              />
            );
          })}
        </Tasks>
      </Face>
    );
  }

  const at = hover === null ? undefined : rows[hover];
  const { value, unit } = at ? at.says : headline;
  const long = value.length + (unit.length > 6 ? 0 : unit.length * 0.4) > 5;
  const shown = at?.name ?? line;
  const target = itemOf(rows[0]!.id);
  const action = has('button') && target ? actionsFor(target).find((one) => one.id === recipe.action) : undefined;
  const sum = rows.reduce((total, row) => total + (row.value ?? 0), 0);
  return (
    <Face icon={mark} title={title} aside={at && !small ? at.name : note}>
      <Big
        value={value}
        unit={small && unit.length > 6 ? undefined : unit}
        size={small && long ? 34 : undefined}
        tone={tone && kindOfTone[tone]}
      />
      {has('line') && small && <Under>{unit.length > 6 ? unit : shown}</Under>}
      {!small && !action && shown && (
        <div className="pairs">
          <Pair
            label={
              recipe.sort === 'lowest'
                ? 'Lowest'
                : recipe.sort === 'newest'
                  ? 'Newest'
                  : recipe.total || reading.source.way === 'count'
                    ? 'Includes'
                    : 'Highest'
            }
            value={recipe.total ? rows[0]!.name : shown}
          />
        </div>
      )}
      {has('bars') && (
        <Bars
          className={small ? 'days short' : 'days'}
          stacks={rows.slice(0, MOST).map((row) => ({
            key: row.id,
            parts: [{ value: Math.max(0, row.value ?? 1), tone: row.tone ? tones[row.tone] : 'tint' }],
          }))}
          hover={hover}
          onHover={setHover}
        />
      )}
      {has('graph') && <Area values={series.values[0] ?? []} className={small ? 'ground low' : 'ground'} />}
      {has('meter') && (
        <Meter
          value={
            reading.source.value.type === 'percent' ? (reading.value ?? 0) / 100 : sum ? (reading.value ?? 0) / sum : 0
          }
          segments={small ? 8 : 16}
          className="bar low"
        />
      )}
      {action && target && (
        <FootAct>
          <ActionAct action={action} on={{ kind: target.kind, id: target.id }} />
        </FootAct>
      )}
    </Face>
  );
}

export default function MadeFace({ id, size, source, kind }: FaceProps) {
  const made = useList('made').find((one) => one.id === source);
  const [pluginId, widget] = (kind ?? '').split(':');
  const plugin = pluginId ? pluginOf(pluginId) : undefined;
  const recipe = made?.recipe ?? plugin?.widgets.find((one) => one.id === widget);
  if (!recipe)
    return (
      <Face icon="puzzle" title="Widget">
        <Empty>Not available</Empty>
      </Face>
    );
  const mark = made ? (
    <AiTag />
  ) : plugin?.logo ? (
    <Logo name={plugin.logo} label={plugin.name} size={18} />
  ) : (
    <Icon name={isIcon(plugin?.icon) ? plugin.icon : 'puzzle'} size={14} weight={1.9} />
  );
  return <Drawn id={id} recipe={recipe} size={size} mark={mark} aside={made ? undefined : plugin?.name} />;
}
