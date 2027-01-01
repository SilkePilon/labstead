import type { Ref } from 'react';
import { useFormat } from '../format';
import { Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { DownloadRow } from '../widgets/media/download-row';
import { type Download, isStuck, useDownloads } from '../widgets/media/use-downloads';
import { ActEach, useOfferOf } from '../widgets/offers';
import { speedText } from '../widgets/short';
import type { Source } from '../widgets/source';
import { useMany } from './many';
import { RowMenu } from './row-menu';
import { Frame } from './Sheet';

const actionsOf = (load: Download) => [
  ...(isStuck(load) ? [load.progress >= 100 ? 'replace' : 'accept'] : [load.state === 'stopped' ? 'resume' : 'pause']),
  { id: 'remove', input: { files: false } },
  { id: 'remove', label: 'Remove with files', input: { files: true } },
];
const Row = ({ load, source, ref }: { load: Download; source?: Source; ref?: Ref<HTMLLIElement> }) => (
  <DownloadRow
    ref={ref}
    load={load}
    source={source}
    wide
    act={load.state !== 'succeeded' && <RowMenu item={load} actions={actionsOf(load)} />}
  />
);
export default function Queue() {
  const format = useFormat();
  const { rows, open, stuck, paused, timed, speed, state, sources } = useDownloads();
  const offerOf = useOfferOf();
  const many = useMany(rows, 'downloads', ({ name, note = '' }) => `${name} ${note}`);
  const action = paused ? 'resume' : 'pause';
  const targets = open.filter(
    (load) => (paused ? load.state === 'stopped' : load.state !== 'stopped') && offerOf(load, action),
  );
  const health = stuck ? `${stuck} ${stuck === 1 ? 'needs' : 'need'} attention` : 'no issues';
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="download" size={18} />}
      title="Downloads"
      note={
        rows.length
          ? `${paused ? 'Paused' : timed ? speedText(format, speed) : `${open.length} active`}, ${health}`
          : undefined
      }
      actions={
        targets.length > 1 && (
          <ActEach
            key={action}
            id="downloads"
            action={action}
            on={targets}
            label={paused ? 'Resume all' : 'Pause all'}
            done={paused ? 'Resumed' : 'Paused'}
          />
        )
      }
      bar={many.bar}
    >
      <Tasks open>
        {many.list.map((load) => (
          <Row key={load.id} load={load} source={sources.many ? sources.of(load) : undefined} />
        ))}
      </Tasks>
      {!rows.length && state !== 'loading' && <p className="none">No downloads</p>}
      {many.end}
    </Frame>
  );
}
