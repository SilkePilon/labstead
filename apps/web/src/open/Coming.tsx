import { useFormat, useMinute } from '../format';
import { useAction } from '../live/action';
import { Icon } from '../ui/icon';
import { Switch } from '../ui/light';
import { useOffers } from '../widgets/machines/lib';
import { hourOf, longDay, type Release, useReleases } from '../widgets/media/releases';
import { sortIcon } from '../widgets/media/sorts';
import { type Source, SourceChip } from '../widgets/source';
import { useMany } from './many';
import { Frame } from './Sheet';

function Line({ release, source }: { release: Release; source?: Source }) {
  const format = useFormat();
  const offers = useOffers(release);
  const offer = offers.get(release.wanted ? 'skip' : 'want');
  const work = useAction(offer?.id ?? 'want', release);
  const busy = work.phase === 'asking' || work.phase === 'busy' || work.phase === 'approval';
  const off = !release.wanted && !release.available && offer !== undefined;
  return (
    <div className={`row tall${off ? ' muted' : ''}`}>
      <SourceChip icon={sortIcon(release.type, 'calendar')} source={source} />
      <span className="text">
        <b className="cut">{release.name}</b>
        <span className="cut">{release.note}</span>
      </span>
      <span className="quiet tab">{release.available ? 'In the library' : hourOf(release, format)}</span>
      {offer && !release.available && (
        <span className="contents" title={work.fault}>
          <Switch
            checked={busy ? !release.wanted : Boolean(release.wanted)}
            disabled={busy}
            onCheckedChange={work.run}
            aria-label={`Download ${release.name}`}
          />
        </span>
      )}
    </div>
  );
}
export default function Coming() {
  const format = useFormat();
  useMinute();
  const { list, week, state, sources } = useReleases();
  const many = useMany(list, 'releases', ({ name, note = '' }) => `${name} ${note}`);
  const days = [...Map.groupBy(many.list, ({ releasedAt }) => format.dayKey(releasedAt))];
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="calendar" size={18} />}
      title="Upcoming"
      note={week ? `${format.plural(week, 'release')} this week` : undefined}
      bar={many.bar}
    >
      {days.map(([day, group]) => (
        <section key={day}>
          <h3 className="sub">{longDay(group[0]!.releasedAt, format)}</h3>
          <div className="rows">
            {group.map((release) => (
              <Line key={release.id} release={release} source={sources.many ? sources.of(release) : undefined} />
            ))}
          </div>
        </section>
      ))}
      {!list.length && state !== 'loading' && <p className="none">No releases planned</p>}
      {many.end}
    </Frame>
  );
}
