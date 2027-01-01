import { LiveGraph } from '../../dither/charts';
import { useFormat } from '../../format';
import { spanOf } from '../../state/boards';
import { opener, Task, Tasks } from '../../ui/act';
import type { FaceProps } from '../kit';
import { Big, Empty, Under } from '../parts';
import { fitOf, speedOf, speedText } from '../short';
import { SourceFace } from '../source';
import { howOf, StreamMark, StreamRow, useStreams, whoOf } from './stream-row';

const TALL = 2;
export default function Streams({ id, size }: FaceProps) {
  const format = useFormat();
  const { list, rate, feed, state, sources } = useStreams();
  const [w, h] = spanOf(size);
  const at = opener(id);
  const head = { icon: 'play', title: 'Active streams', only: sources.only } as const;
  if (!list.length) return <SourceFace {...head}>{state !== 'loading' && <Empty>No active streams</Empty>}</SourceFace>;
  if (w === 1)
    return (
      <SourceFace {...head}>
        <Big value={list.length} unit="active" size={fitOf(list.length, 'active')} />
        <Under>{rate === undefined ? whoOf(list[0]!) : `${speedText(format, rate)} total`}</Under>
        {rate !== undefined && <LiveGraph feed={feed} className="ground low" />}
      </SourceFace>
    );
  const sourceOf = (stream: (typeof list)[number]) => (sources.many ? sources.of(stream) : undefined);
  if (h === 1)
    return (
      <SourceFace
        {...head}
        aside={
          list.length > TALL || rate === undefined ? format.plural(list.length, 'stream') : speedText(format, rate)
        }
      >
        <Tasks rows={TALL}>
          {list.slice(0, TALL).map((stream) => {
            const { from, go } = at(stream.id, { name: 'streams' });
            return (
              <Task
                key={stream.id}
                go={go}
                lead={<StreamMark stream={stream} source={sourceOf(stream)} size={36} from={from} />}
                title={stream.name}
                note={whoOf(stream)}
                side={howOf(stream)}
              />
            );
          })}
        </Tasks>
      </SourceFace>
    );
  const [value, unit] = speedOf(format, rate ?? 0);
  return (
    <SourceFace {...head} aside={format.plural(list.length, 'stream')}>
      <ul className="streams tall">
        {list.slice(0, TALL).map((stream) => (
          <li key={stream.id}>
            <StreamRow stream={stream} source={sourceOf(stream)} />
          </li>
        ))}
      </ul>
      {rate !== undefined && (
        <>
          <p className="stream-out tab">
            <b>{value}</b> {unit} total
          </p>
          <LiveGraph feed={feed} className="ground" />
        </>
      )}
    </SourceFace>
  );
}
