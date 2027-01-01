import { labelOf } from '@labstead/sdk';
import { useState } from 'react';
import { LiveGraph } from '../dither/charts';
import { useFormat } from '../format';
import { useAction } from '../live/action';
import { kindOf } from '../live/kinds';
import { ActFace } from '../ui/act';
import { Icon } from '../ui/icon';
import { Logo } from '../ui/logo';
import { Field } from '../ui/tabs';
import { useOffers } from '../widgets/machines/lib';
import { lowerFirst } from '../widgets/machines/words';
import { type Stream, StreamRow, useStreams } from '../widgets/media/stream-row';
import { speedOf } from '../widgets/short';
import type { Source } from '../widgets/source';
import { Frame } from './Sheet';

const details = ['video', 'audio', 'subtitles', 'bandwidth'] as const;
function Stop({ stream }: { stream: Stream }) {
  const offer = useOffers(stream).get('stop');
  const [text, setText] = useState<string | null>(null);
  const message = text?.trim();
  const work = useAction('stop', stream, message ? { message } : {});
  if (!offer) return null;
  if (text === null)
    return (
      <button type="button" className="act" onClick={() => setText('')}>
        {offer.name}
      </button>
    );
  return (
    <div className="stop-stream">
      {offer.input?.message && <Field label="Message on the screen" value={text} onValueChange={setText} />}
      <ActFace work={work} label="Stop stream" done={offer.done} main />
      <button type="button" className="act" onClick={() => setText(null)}>
        Cancel
      </button>
    </div>
  );
}
function Watched({ stream, source }: { stream: Stream; source?: Source }) {
  const format = useFormat();
  const fields = kindOf('stream')!.fields;
  const facts = details.filter((field) => stream[field] !== undefined);
  return (
    <li>
      <div className="watch-top">
        <StreamRow stream={stream} source={source} />
        <Stop stream={stream} />
      </div>
      <dl className="watch-facts tab">
        {facts.map((field) => (
          <div key={field}>
            <dt>{labelOf(field, fields[field])}</dt>
            <dd>{field === 'bandwidth' ? speedOf(format, stream.bandwidth!).join(' ') : stream[field]}</dd>
          </div>
        ))}
        {stream.method && (
          <div className="wide">
            <dt>Playback</dt>
            <dd>
              {[
                stream.method === 'transcoding' ? 'Transcoding' : 'Direct play',
                stream.reason && lowerFirst(stream.reason),
              ]
                .filter(Boolean)
                .join(', ')}
            </dd>
          </div>
        )}
        {stream.note && (
          <div>
            <dt>Title</dt>
            <dd>{stream.note}</dd>
          </div>
        )}
      </dl>
    </li>
  );
}
export default function Streams() {
  const format = useFormat();
  const { list, rate, feed, state, sources } = useStreams();
  const [value, unit] = speedOf(format, rate ?? 0);
  const { only } = sources;
  return (
    <Frame
      loading={state === 'loading'}
      lead={only?.logo ? <Logo name={only.logo} label={only.name} size={22} /> : <Icon name="play" size={18} />}
      title="Active streams"
      note={list.length ? `${format.plural(list.length, 'stream')}${only ? ` on ${only.name}` : ''}` : undefined}
    >
      <ul className="watch">
        {list.map((stream) => (
          <Watched key={stream.id} stream={stream} source={sources.many ? sources.of(stream) : undefined} />
        ))}
      </ul>
      {!list.length && state !== 'loading' && <p className="none">No active streams</p>}
      {list.length > 0 && rate !== undefined && (
        <div className="traffic">
          <p className="tab">
            <b>{value}</b> {unit} total
          </p>
          <LiveGraph feed={feed} className="traffic-graph" />
        </div>
      )}
    </Frame>
  );
}
