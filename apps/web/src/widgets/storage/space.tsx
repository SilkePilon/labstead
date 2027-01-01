import { useState } from 'react';
import { Mosaic, type Tile } from '../../dither/mosaic';
import { useFormat } from '../../format';
import { spanOf } from '../../state/boards';
import { openView } from '../../state/ui';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Foot } from '../parts';
import { lastUse, nameOfThing } from './space-words';
import { useSpace, useWaste } from './use-space';

export default function Space({ id, size }: FaceProps) {
  const format = useFormat();
  const { folders, used, free, state } = useSpace();
  const { total: unused, going } = useWaste();
  const [over, setOver] = useState<Tile | null>(null);
  const [w, h] = spanOf(size);
  if (!folders.length)
    return (
      <Face icon="drive" title="Disk usage">
        {state !== 'loading' && <Empty>No disks found</Empty>}
      </Face>
    );
  const map = {
    folders,
    going: (thing: Tile['thing']) => Boolean(thing.unused) && going.has(thing.name),
    onHover: setOver,
    onPick: (tile: Tile) => openView({ name: 'space', id: tile.folder }, id),
  };
  const named = over && `${nameOfThing(format, over.thing)}, ${format.bytes(over.thing.bytes)}`;
  const type = folders.find(({ key }) => key === over?.folder)?.type ?? 'folder';
  const waste = (
    <span className="unused">
      {unused > 0 && <i />}
      {unused > 0 ? `${format.bytes(unused)} unused` : 'No unused data'}
    </span>
  );
  const [value, unit] = format.parts.bytes(used);
  if (h === 1)
    return (
      <Face
        icon="drive"
        title="Disk usage"
        aside={w === 1 ? undefined : (named ?? (free === undefined ? undefined : `${format.bytes(free)} free`))}
      >
        <Big value={value} unit={unit} />
        {w > 1 && <Foot left={waste} />}
        <Mosaic {...map} className={w === 1 ? 'strip' : 'side'} />
      </Face>
    );
  return (
    <Face icon="drive" title="Disk usage" aside={named ?? format.bytes(used)}>
      <Mosaic {...map} labels className="with-foot" />
      <p className="foot tab">
        {over ? <span className="cut">{lastUse(format, over.thing, type)}</span> : waste}
        {free !== undefined && <span>{format.bytes(free)} free</span>}
      </p>
    </Face>
  );
}
