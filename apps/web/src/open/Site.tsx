import { useState } from 'react';
import { Area } from '../dither/charts';
import { useFormat, useMinute } from '../format';
import { useSeries } from '../live/series';
import { pushView, type View } from '../state/ui';
import { Go } from '../ui/act';
import { Icon } from '../ui/icon';
import { useById } from '../widgets/machines/lib';
import { SiteMark } from '../widgets/sites/site-row';
import { type Site, useAudience, useSites } from '../widgets/sites/use-sites';
import { Globe, TopPages } from './audience';
import { valueAt } from './period';
import { Frame } from './Sheet';
import { type Span, SpanTabs, useVisitorFigure } from './visitor-figure';

const safe = (link: string | undefined) => (link && /^https?:\/\//i.test(link) ? link : undefined);
function Found({ site, visitors, errors }: { site: Site; visitors?: number; errors?: number }) {
  const format = useFormat();
  useMinute();
  const { countries, pages } = useAudience(site.id);
  const [span, setSpan] = useState<Span>('day');
  const counts = site.visitors !== undefined;
  const { figure, chart, loading } = useVisitorFigure({ ids: counts ? [site.id] : [], span, today: visitors });
  const [hover, setHover] = useState<number | null>(null);
  const speed = useSeries('site', site.responseTime === undefined ? undefined : site.id, 'responseTime', span);
  const app = useById('app').get(site.app ?? '');
  const link = safe(site.link) ?? (site.hosts?.[0] ? `https://${site.hosts[0]}` : undefined);
  const at = valueAt(speed.values, hover);
  const down = site.state === 'down';
  const facts: [string, React.ReactNode][] = [
    ['Address', site.hosts?.join(', ')],
    ['Online now', site.online === undefined ? undefined : format.count(Math.round(site.online))],
    ['Page views', site.views === undefined ? undefined : format.count(site.views)],
    [
      'Errors today',
      errors === undefined ? undefined : <span className={errors ? 'bad' : ''}>{format.count(errors)}</span>,
    ],
    ['Version', site.version],
    ['Last deploy', site.deployedAt === undefined ? undefined : format.ago(site.deployedAt)],
  ];
  const shown = facts.filter(([, value]) => value !== undefined);
  return (
    <Frame
      loading={loading}
      lead={<SiteMark site={site} size={42} />}
      title={site.name}
      note={<span className={down ? 'bad' : undefined}>{down ? 'Down' : 'Online'}</span>}
      actions={
        <>
          {(counts || site.responseTime !== undefined) && <SpanTabs value={span} onPick={setSpan} />}
          {app && <Go label="View app" run={() => pushView({ name: 'app', id: app.id })} />}
          {link && <Go label="Open" run={() => window.open(link, '_blank', 'noopener')} />}
        </>
      }
    >
      {countries.length > 0 ? (
        <Globe countries={countries}>{figure}</Globe>
      ) : (
        counts && <div className="visit-plain">{figure}</div>
      )}
      {chart}
      {site.responseTime !== undefined && (
        <>
          <h3 className="sub">
            Response time <span className="tab">{format.duration(at ?? site.responseTime)}</span>
          </h3>
          <Area values={speed.values} hover={hover} onHover={setHover} className="chart low" />
        </>
      )}
      {shown.length > 0 && (
        <dl className="facts">
          {shown.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd className="cut">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <TopPages pages={pages} single />
      {!counts && !countries.length && !shown.length && site.responseTime === undefined && (
        <p className="none">No visitor data</p>
      )}
    </Frame>
  );
}
export default function SiteView({ id }: View) {
  const { list, state, visitorsOf, errorsOf } = useSites(id);
  const site = list[0];
  if (site) return <Found key={site.id} site={site} visitors={visitorsOf(site)} errors={errorsOf(site)} />;
  return (
    <Frame loading={state === 'loading'} lead={<Icon name="globe" size={18} />} title="Site">
      <p className="none">{state === 'loading' ? 'Loading…' : 'Site not found'}</p>
    </Frame>
  );
}
