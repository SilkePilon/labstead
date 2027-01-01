import { LiveGraph } from '../../dither/charts';
import { useFormat } from '../../format';
import { useLiveField } from '../../live/feed';
import { Logo } from '../../ui/logo';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Pair, Under } from '../parts';
import { useSiteMark } from './site-row';
import { type Site, useSites } from './use-sites';

function Shown({ site, visitors, errors, small }: { site: Site; visitors?: number; errors?: number; small: boolean }) {
  const format = useFormat();
  const logo = useSiteMark(site);
  const field = site.online === undefined ? 'responseTime' : 'online';
  const { feed } = useLiveField('site', site.id, field, site[field], field === 'online' ? 3 : 60);
  const down = site.state === 'down';
  return (
    <Face
      icon={logo ? <Logo name={logo} label={site.name} size={18} /> : 'globe'}
      title={site.name}
      className={logo ? 'app-face' : undefined}
    >
      {down ? (
        <Big value="Down" size={36} tone="bad" />
      ) : visitors === undefined ? (
        site.responseTime === undefined ? (
          <Big value="Online" size={34} />
        ) : (
          <Big value={Math.round(site.responseTime)} unit="ms" />
        )
      ) : (
        <Big value={format.count(visitors)} unit={small ? undefined : visitors === 1 ? 'visitor' : 'visitors'} />
      )}
      {small ? (
        <Under tone={errors ? 'bad' : undefined}>
          {errors
            ? format.plural(errors, 'error')
            : visitors !== undefined
              ? 'visitors today'
              : site.responseTime !== undefined && 'response time'}
        </Under>
      ) : (
        <div className="pairs">
          {visitors !== undefined && site.responseTime !== undefined && (
            <Pair label="Response time" value={`${Math.round(site.responseTime)} ms`} />
          )}
          {errors !== undefined && (
            <Pair label="Errors" value={format.count(errors)} tone={errors ? 'bad' : undefined} />
          )}
        </div>
      )}
      {site[field] !== undefined && <LiveGraph feed={feed} className={small ? 'ground low' : 'ground'} />}
    </Face>
  );
}
export default function SiteCard({ size, source }: FaceProps) {
  const { list, state, visitorsOf, errorsOf } = useSites(source);
  const site = list[0];
  if (site)
    return (
      <Shown key={site.id} site={site} visitors={visitorsOf(site)} errors={errorsOf(site)} small={size === '1x1'} />
    );
  return (
    <Face icon="globe" title="Site">
      {state !== 'loading' && <Empty>{source ? 'Not found' : 'No sites found'}</Empty>}
    </Face>
  );
}
