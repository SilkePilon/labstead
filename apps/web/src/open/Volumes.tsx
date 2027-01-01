import { useEffect, useState } from 'react';
import { Area } from '../dither/charts';
import { DAY, useFormat } from '../format';
import { keepPlace, pushView, type View } from '../state/ui';
import { Task, Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { Find } from '../ui/tabs';
import { useById } from '../widgets/machines/lib';
import { PAST_DAYS, useVolumes } from '../widgets/storage/use-volumes';
import { VolumeMark, VolumeRow } from '../widgets/storage/volume-row';
import { Frame } from './Sheet';

const MANY = 12;
const LONGEST = 180;
const SHORT = 60;
const POINTS = 140;
export default function Volumes({ id }: View) {
  const format = useFormat();
  const { list, all, state } = useVolumes();
  const apps = useById('app');
  const [pick, setPick] = useState(id);
  const [find, setFind] = useState('');
  useEffect(() => keepPlace({ id: pick }));
  const one = list.find(({ volume }) => volume.id === pick) ?? list[0];
  const words = find.trim().toLowerCase();
  const fits = ({ name, app, apps: users }: { name: string; app?: string; apps?: string[] }) =>
    `${name} ${[app, ...(users ?? [])].map((own) => apps.get(own ?? '')?.name ?? '').join(' ')}`
      .toLowerCase()
      .includes(words);
  const shown = list.filter(({ volume }) => fits(volume));
  const sized = new Set(list.map(({ volume }) => volume.id));
  const plain = all.filter((volume) => !sized.has(volume.id) && fits(volume));
  const ahead = one?.fullIn === undefined ? SHORT : Math.min(LONGEST, Math.max(7, (one.fullIn / DAY) * 1.1));
  const length = PAST_DAYS + ahead;
  const values = one
    ? Array.from({ length: POINTS }, (_, i) => {
        const day = -PAST_DAYS + (i / (POINTS - 1)) * length;
        if (day >= 0) return Math.min(one.size, one.used + day * Math.max(0, one.perDay ?? 0));
        const at = ((day + PAST_DAYS) / PAST_DAYS) * (one.values.length - 1);
        const [before, after] = [one.values[Math.floor(at)], one.values[Math.ceil(at)]];
        return before == null || after == null ? null : before + (after - before) * (at % 1);
      })
    : [];
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="database" size={18} />}
      title="Volume forecast"
      note={list.length ? `Based on the last ${PAST_DAYS} days` : undefined}
      bar={all.length > MANY && <Find label="Search volumes" value={find} onValueChange={setFind} />}
    >
      {one && (
        <>
          <div className="figure">
            <p className="big title">{one.note}</p>
            <p className="figure-line cut">
              {[one.volume.name, one.perDay !== undefined && one.perDay > 1e6 && `${format.bytes(one.perDay)} per day`]
                .filter(Boolean)
                .join(', ')}
            </p>
          </div>
          <Area
            key={`${one.volume.id}${one.size}`}
            values={values}
            top={one.size * 1.04}
            mark={PAST_DAYS / length}
            forecast={ahead / length}
            className="chart short"
          />
          <div className="axis tab" aria-hidden>
            <span style={{ left: `${(PAST_DAYS / length) * 100}%` }}>Now</span>
          </div>
        </>
      )}
      <Tasks open className="volume-list">
        {shown.map((each) => (
          <VolumeRow key={each.volume.id} one={each} apps={apps} go={() => setPick(each.volume.id)} />
        ))}
        {plain.map((volume) => (
          <Task
            key={volume.id}
            go={() => pushView({ name: 'volume', id: volume.id })}
            lead={<VolumeMark volume={volume} apps={apps} />}
            title={volume.name}
            note={volume.problem ?? 'No size limit'}
            side={volume.used === undefined ? '–' : format.bytes(volume.used)}
          />
        ))}
      </Tasks>
      {!shown.length && !plain.length && state !== 'loading' && (
        <p className="none">{find ? `No results for “${find}”` : 'No volumes found'}</p>
      )}
    </Frame>
  );
}
