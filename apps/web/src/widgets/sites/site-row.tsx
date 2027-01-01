import { Area } from '../../dither/charts';
import { useFormat } from '../../format';
import type { Values } from '../../live/series';
import { Chip } from '../../ui/act';
import { AppMark } from '../../ui/logo';
import { Name } from '../../ui/name';
import { useById } from '../machines/lib';
import type { Site } from './use-sites';

export function useSiteMark(site: Pick<Site, 'logo' | 'app'> | undefined) {
  const apps = useById('app');
  return site?.logo ?? (site?.app === undefined ? undefined : apps.get(site.app)?.logo);
}
export function SiteMark({ site, size, from }: { site: Site; size: number; from?: string }) {
  const logo = useSiteMark(site);
  return logo ? (
    <AppMark name={logo} label={site.name} size={size} from={from} />
  ) : (
    <Chip icon="globe" size={size} from={from} />
  );
}
export function useSiteNote(site: Site, errors: number | undefined): [text: string, bad: boolean] {
  const format = useFormat();
  if (site.state === 'down') return ['Down', true];
  if (errors) return [`${format.plural(errors, 'error')} today`, true];
  if (site.deployedAt !== undefined) return [`Deployed ${format.past(site.deployedAt)}`, false];
  return [site.hosts?.[0] ?? 'Online', false];
}
export function SiteRow({
  site,
  visitors,
  errors,
  day,
  wide,
  from,
  go,
}: {
  site: Site;
  visitors?: number;
  errors?: number;
  day?: Values;
  wide?: boolean;
  from?: string;
  go: () => void;
}) {
  const format = useFormat();
  const [note, bad] = useSiteNote(site, errors);
  return (
    <li>
      <button
        type="button"
        className="site"
        aria-label={`Open ${site.name}`}
        onClick={(event) => {
          event.stopPropagation();
          go();
        }}
      >
        <SiteMark site={site} size={38} from={from} />
        <span className="site-name">
          <b className="cut">
            <Name>{site.name}</Name>
          </b>
          <span className={`cut${bad ? ' bad' : ''}`}>{note}</span>
        </span>
        {wide &&
          (day?.some((value) => value !== null) ? (
            <Area values={day} top={Math.max(1, ...day.map((value) => value ?? 0)) * 1.25} className="site-plot" />
          ) : (
            <span />
          ))}
        <span className="site-fact tab">
          {site.responseTime !== undefined && (
            <>
              <b>{Math.round(site.responseTime)}</b> ms
            </>
          )}
        </span>
        <span className="site-fact tab">
          <b>{visitors === undefined ? '–' : format.count(visitors)}</b> {wide ? 'visitors' : ''}
        </span>
      </button>
    </li>
  );
}
