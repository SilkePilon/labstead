import { LiveGraph, Meter } from '../../dither/charts';
import { useFormat } from '../../format';
import { spanOf } from '../../state/boards';
import { opener, Tasks } from '../../ui/act';
import type { FaceProps } from '../kit';
import { Big, Empty, Under } from '../parts';
import { fitOf, speedOf, speedText } from '../short';
import { SourceFace } from '../source';
import { DownloadRow } from './download-row';
import { useDownloads } from './use-downloads';

export default function Queue({ id, size }: FaceProps) {
  const format = useFormat();
  const { rows, open, stuck, paused, timed, speed, part, feed, state, sources } = useDownloads();
  const [w, h] = spanOf(size);
  const at = opener(id);
  const head = { icon: 'download', title: 'Downloads' } as const;
  if (!rows.length) return <SourceFace {...head}>{state !== 'loading' && <Empty>No downloads</Empty>}</SourceFace>;
  if (w === 1) {
    const [value, unit] = speedOf(format, speed);
    return (
      <SourceFace {...head}>
        {paused ? (
          <Big value={open.length} unit="paused" />
        ) : open.length ? (
          timed ? (
            <Big value={value} unit={unit} size={fitOf(value, unit)} />
          ) : (
            <Big value={open.length} unit="active" />
          )
        ) : (
          <Big value={stuck || rows.length} unit={stuck ? 'stalled' : 'done'} />
        )}
        <Under tone={stuck ? 'warn' : undefined}>
          {stuck ? `${stuck} ${stuck === 1 ? 'needs' : 'need'} attention` : 'No issues'}
        </Under>
        {paused ? (
          <Meter value={part} tone="#7c838b" rows={5} className="bar low" />
        ) : (
          open.length > 0 && timed && <LiveGraph feed={feed} className="ground low" />
        )}
      </SourceFace>
    );
  }
  const count = h === 2 ? 5 : 2;
  return (
    <SourceFace
      {...head}
      aside={
        paused ? 'Paused' : open.length && timed ? speedText(format, speed) : format.plural(rows.length, 'download')
      }
    >
      <Tasks rows={count}>
        {rows.slice(0, count).map((load) => (
          <DownloadRow
            key={load.id}
            load={load}
            source={sources.many ? sources.of(load) : undefined}
            {...at(load.id, { name: 'queue' })}
          />
        ))}
      </Tasks>
    </SourceFace>
  );
}
