import { useMemo, useState } from 'react';
import { Bars } from '../dither/charts';
import { HOUR, useFormat } from '../format';
import { useSeriesOf } from '../live/series';
import { pushView } from '../state/ui';
import { Icon } from '../ui/icon';
import { SiteRow } from '../widgets/sites/site-row';
import { type Site, useSites } from '../widgets/sites/use-sites';
import { useMany } from './many';
import { Axis } from './period';
import { useRises } from './rises';
import { Frame } from './Sheet';

const POINTS = 90;
const CHARTS = 60;
export default function Sites() {
  const format = useFormat();
  const { list, state, visitorsOf, errorsOf } = useSites();
  const many = useMany(list, 'sites', ({ name, hosts = [] }) => `${name} ${hosts.join(' ')}`);
  const [hover, setHover] = useState<number | null>(null);
  const counted = (['requests', 'visitors'] as const).find((field) => list.some((site) => site[field] !== undefined));
  const targets = useMemo(
    () =>
      counted
        ? list.filter((site) => site[counted] !== undefined).map(({ id }) => ({ kind: 'site', id, field: counted }))
        : [],
    [list.map(({ id }) => id).join(), counted],
  );
  const { values, total, from, to, state: reading } = useRises(targets, 'day');
  const timed = many.list.filter(({ responseTime }) => responseTime !== undefined).slice(0, CHARTS);
  const speeds = useSeriesOf(
    timed.map(({ id }) => ({ kind: 'site', id, field: 'responseTime' })),
    'day',
    POINTS,
  );
  const dayOf = (site: Site) => speeds.values[timed.indexOf(site)];
  const down = list.filter((site) => site.state === 'down');
  const broken = list.filter((site) => errorsOf(site));
  const today = list.reduce((sum, site) => sum + (visitorsOf(site) ?? 0), 0);
  const note = down.length
    ? `${down.map(({ name }) => name).join(', ')} down`
    : broken.length
      ? broken.map((site) => `${format.plural(errorsOf(site)!, 'error')} on ${site.name}`).join(', ')
      : 'All online';
  return (
    <Frame
      loading={state === 'loading' || reading === 'loading'}
      lead={<Icon name="globe" size={18} />}
      title="Sites"
      note={list.length ? <span className={down.length ? 'bad' : undefined}>{note}</span> : undefined}
      bar={many.bar}
    >
      {total !== undefined && !many.words && (
        <>
          <div className="figure">
            <p className="big tab">
              {format.count(Math.round(hover === null ? total : (values[hover] ?? 0)))}
              <small>{counted === 'requests' ? 'requests' : 'visitors'}</small>
            </p>
            <p className="figure-line">
              {hover === null
                ? counted === 'requests'
                  ? `Last 24 hours, ${format.plural(today, 'visitor')} today`
                  : 'Last 24 hours'
                : `Between ${format.clock(from + hover * HOUR)} and ${format.clock(from + (hover + 1) * HOUR)}`}
            </p>
          </div>
          <Bars
            className="chart low"
            stacks={values.map((value, i) => ({ key: String(i), parts: [{ value: value ?? 0, tone: 'tint' }] }))}
            hover={hover}
            onHover={setHover}
          />
          <Axis period="day" from={from} to={to} />
        </>
      )}
      <ul className="sites open">
        {many.list.map((site) => (
          <SiteRow
            key={site.id}
            site={site}
            visitors={visitorsOf(site)}
            errors={errorsOf(site)}
            day={dayOf(site)}
            wide
            go={() => pushView({ name: 'site', id: site.id })}
          />
        ))}
      </ul>
      {!list.length && state !== 'loading' && <p className="none">No sites found</p>}
      {many.end}
    </Frame>
  );
}
