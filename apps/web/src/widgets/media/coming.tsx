import { useFormat, useMinute } from '../../format';
import { spanOf } from '../../state/boards';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Foot, Under } from '../parts';
import { hourOf, shortDay, useReleases } from './releases';
import { sortIcon } from './sorts';

export default function Coming({ size }: FaceProps) {
  const format = useFormat();
  useMinute();
  const { list, week, state } = useReleases();
  const [w, h] = spanOf(size);
  const next = list.find(({ available }) => !available) ?? list[0];
  if (!next)
    return (
      <Face icon="calendar" title="Upcoming">
        {state !== 'loading' && <Empty>No releases planned</Empty>}
      </Face>
    );
  if (w === 1) {
    const day = shortDay(next.releasedAt, format);
    const hour = hourOf(next, format);
    return (
      <Face icon={sortIcon(next.type, 'calendar')} title="Upcoming">
        <Big value={hour || day} size={36} />
        <Under>{next.name}</Under>
        <Foot left={hour ? day : next.note} />
      </Face>
    );
  }
  return (
    <Face icon="calendar" title="Upcoming" aside={week ? `${week} this week` : undefined}>
      <ul
        className={`agenda${h === 1 ? ' brief' : ''}`}
        style={{ gridTemplateRows: `repeat(${h === 1 ? 2 : 5}, 1fr)` }}
      >
        {list.slice(0, h === 1 ? 2 : 5).map((release) => (
          <li key={release.id}>
            <span className="date">
              <span>{shortDay(release.releasedAt, format)}</span>
              <b className="tab">{format.date(release.releasedAt).split(' ')[0]}</b>
            </span>
            <span className="text">
              <b className="cut">{release.name}</b>
              <span className="cut">{release.note}</span>
            </span>
            <span className="tab">{release.available ? 'Added' : hourOf(release, format)}</span>
          </li>
        ))}
      </ul>
    </Face>
  );
}
