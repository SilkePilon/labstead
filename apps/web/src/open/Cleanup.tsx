import type { SpaceUnused } from '@labstead/protocol';
import { type Ref, useState } from 'react';
import { Mosaic } from '../dither/mosaic';
import { useFormat } from '../format';
import { useCall, useMay } from '../live/hooks';
import { Locked } from '../settings/Locked';
import { Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { useSpace, useWaste } from '../widgets/storage/use-space';
import { CleanAll, WasteRow } from '../widgets/storage/waste';
import { Frame } from './Sheet';

const PATHS = 200;
function Paths({ one }: { one: SpaceUnused }) {
  const format = useFormat();
  const { data, state, fault } = useCall('space.paths', { id: one.id });
  const list = [...(data ?? [])].sort((a, b) => b.bytes - a.bytes);
  return (
    <ul className="waste-paths tab">
      {list.slice(0, PATHS).map(({ path, bytes }) => (
        <li key={path}>
          <code title={path}>{path}</code>
          <span>{format.bytes(bytes)}</span>
        </li>
      ))}
      {list.length > PATHS && <li className="quiet">{format.plural(list.length - PATHS, 'more file')}</li>}
      {!data && <li className="quiet">{state === 'loading' ? 'Loading…' : fault}</li>}
    </ul>
  );
}
function Line({ one, ref }: { one: SpaceUnused; ref?: Ref<HTMLLIElement> }) {
  const may = useMay('delete');
  const [open, setOpen] = useState(false);
  const shows = may && one.from === 'scan';
  return (
    <>
      <WasteRow ref={ref} one={one} go={shows ? () => setOpen(!open) : undefined} />
      {open && (
        <li className="waste-open">
          <Paths one={one} />
        </li>
      )}
    </>
  );
}
export default function Cleanup() {
  const format = useFormat();
  const { list, total, going, state, may } = useWaste();
  const { folders } = useSpace();
  const shown = folders.some(({ kids }) => kids.some(({ unused }) => unused));
  if (!may)
    return (
      <Frame lead={<Icon name="broom" size={18} />} title="Cleanup">
        <Locked>Cleanup needs the permission “Delete data”.</Locked>
      </Frame>
    );
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="broom" size={18} />}
      title="Cleanup"
      note={total ? `${format.bytes(total)} can be deleted` : undefined}
      foot={
        list.length > 0 && (
          <>
            <span className="grow" />
            <CleanAll />
          </>
        )
      }
    >
      {shown && (
        <Mosaic
          folders={folders}
          only
          going={(thing) => Boolean(thing.unused) && going.has(thing.name)}
          labels
          className="map low"
        />
      )}
      <Tasks open>
        {list.map((one) => (
          <Line key={one.id} one={one} />
        ))}
      </Tasks>
      {!list.length && state !== 'loading' && <p className="none">No unused data</p>}
    </Frame>
  );
}
