import { useEffect, useState } from 'react';
import { Mosaic, Swatch, type Tile } from '../dither/mosaic';
import { useFormat, useMinute } from '../format';
import { run } from '../live/call';
import { useMay } from '../live/hooks';
import { keepPlace, type View } from '../state/ui';
import { Act, Chip, Tasks } from '../ui/act';
import { Icon, isIcon } from '../ui/icon';
import { AppMark } from '../ui/logo';
import { Tabs } from '../ui/tabs';
import { useById } from '../widgets/machines/lib';
import { fullText } from '../widgets/machines/words';
import { lastUse, nameOfThing, whatOf } from '../widgets/storage/space-words';
import { useGrowth } from '../widgets/storage/use-growth';
import { belongs, type Folder, useOpened, useSpace, useWaste } from '../widgets/storage/use-space';
import { CleanAll, WasteRow } from '../widgets/storage/waste';
import { finished } from './ask';
import { Frame } from './Sheet';

const Mark = ({ folder }: { folder: Folder }) =>
  folder.logo ? (
    <AppMark name={folder.logo} label={folder.name} />
  ) : (
    <Chip icon={isIcon(folder.icon) ? folder.icon : 'folder'} />
  );
const Key = ({ unused }: { unused: number }) => {
  const format = useFormat();
  return (
    <ul className="map-key" aria-label="Legend">
      <li>
        <span className="map-fade">
          <i />
          <i />
          <i />
          <i />
        </span>
        Recently used
      </li>
      {unused > 0 && (
        <li>
          <i className="unused-dot" /> {format.bytes(unused)} unused
        </li>
      )}
    </ul>
  );
};

const THINGS = 30;
export default function Space({ id, tab }: View) {
  const format = useFormat();
  useMinute();
  const [disk, setDisk] = useState(tab);
  const { disks, folders, used, free, scanned, busy, state, faults, asleep } = useSpace(disk);
  const { list, total, going } = useWaste();
  const machines = useById('machine');
  const { fullIn } = useGrowth();
  const mayScan = useMay('jobs');
  const [scope, setScope] = useState(id ?? 'all');
  const [over, setOver] = useState<Tile | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  useEffect(() => keepPlace({ id: scope, tab: disk }));
  const folder = useOpened(folders.find(({ key }) => key === scope) ?? null);
  const shownFolders = folder ? folders.map((one) => (one.key === folder.key ? folder : one)) : folders;
  const type = folder?.type ?? folders.find(({ key }) => key === over?.folder)?.type ?? 'folder';
  const [value, unit] = format.parts.bytes(over?.thing.bytes ?? folder?.bytes ?? used);
  const here = folder ? list.filter((one) => belongs(one, folder)) : [];
  const pick = (next: string) => {
    setOver(null);
    setFocus(null);
    setScope(next);
  };
  const zoom = (steps: number, tile: Tile | null) => {
    if (steps > 0 ? !folder && tile : folder) pick(steps > 0 ? tile!.folder : 'all');
  };
  const nameOf = (one: (typeof disks)[number]) => {
    const machine = machines.get(one.machine ?? '')?.name;
    return disks.filter(({ name }) => name === one.name).length > 1 && machine ? `${machine}, ${one.name}` : one.name;
  };
  const scan = async (wake: boolean) => {
    const task = await run('space.scan', { ...(disk && { root: disk }), wake });
    await finished(task.id);
  };
  const added = folder?.added && folder.added > 1e6 ? `${format.bytes(folder.added)} added this month` : '';
  const line = over
    ? [nameOfThing(format, over.thing), lastUse(format, over.thing, type)].filter(Boolean).join('. ')
    : folder
      ? [whatOf(format, folder), added].filter(Boolean).join(', ')
      : [free !== undefined && `${format.bytes(free)} free`, !disk && fullText(fullIn)].filter(Boolean).join('. ');
  const note = busy
    ? 'Scanning…'
    : faults.length
      ? `${faults[0]!.name} could not be scanned${faults[0]!.fault ? `: ${faults[0]!.fault}` : ''}`
      : scanned === undefined
        ? asleep.length
          ? 'Not scanned, the disk is asleep'
          : 'Not scanned yet'
        : `Scanned ${format.past(scanned)}`;
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="drive" size={18} />}
      title="Disk usage"
      note={disks.length ? note : undefined}
      actions={
        mayScan &&
        disks.length > 0 && (
          <Act
            id={`scan ${disk ?? ''}`}
            label={asleep.length ? 'Wake and scan' : 'Scan now'}
            done="Scanned"
            start={() => scan(asleep.length > 0)}
          />
        )
      }
      bar={
        folders.length > 0 && (
          <>
            {disks.length > 1 && !folder && (
              <Tabs
                label="Disk"
                options={[
                  { value: 'all', label: 'All disks' },
                  ...disks.map((one) => ({ value: one.id, label: nameOf(one) })),
                ]}
                value={disk ?? 'all'}
                onValueChange={(next) => {
                  setOver(null);
                  setDisk(next === 'all' ? undefined : next);
                }}
              />
            )}
            {(disks.length < 2 || folder) && (
              <Tabs
                label="Folder"
                options={[
                  { value: 'all', label: 'All' },
                  ...folders.map(({ key, name }) => ({ value: key, label: name })),
                ]}
                value={folder ? scope : 'all'}
                onValueChange={pick}
              />
            )}
          </>
        )
      }
      foot={
        folders.length > 0 && (
          <>
            <Key unused={folder ? here.reduce((sum, { bytes }) => sum + bytes, 0) : total} />
            <span className="grow" />
            {!folder && !disk && total > 0 && <CleanAll />}
          </>
        )
      }
    >
      {!folders.length ? (
        <p className="none">{state === 'loading' ? 'Loading…' : 'No disks found'}</p>
      ) : (
        <>
          <div className="figure">
            <p className="big tab">
              {value}
              <small>{unit}</small>
            </p>
            <p className="figure-line cut">{line}</p>
          </div>
          <Mosaic
            folders={shownFolders}
            scope={folder?.key ?? null}
            focus={focus}
            going={(thing) => Boolean(thing.unused) && going.has(thing.name)}
            labels
            onHover={setOver}
            onPick={folder ? undefined : (tile) => pick(tile.folder)}
            onTurn={zoom}
            className="map"
          />
          {here.length > 0 && (
            <Tasks open className="space-waste">
              {here.map((one) => (
                <WasteRow key={one.id} one={one} />
              ))}
            </Tasks>
          )}
          <ul className="space-list tab" key={scope}>
            {folder
              ? folder.kids
                  .filter(({ many, unused }) => !many && !unused)
                  .slice(0, THINGS)
                  .map((thing) => (
                    <li
                      key={thing.key}
                      onPointerEnter={() => setFocus(thing.key)}
                      onPointerLeave={() => setFocus(null)}
                    >
                      <div>
                        <Swatch thing={thing} />
                        <span className="text">
                          <b className="cut">{thing.name}</b>
                          <span className="cut">{lastUse(format, thing, folder.type)}</span>
                        </span>
                        <span>{format.bytes(thing.bytes)}</span>
                      </div>
                    </li>
                  ))
              : folders.map((one) => (
                  <li key={one.key} onPointerEnter={() => setFocus(one.key)} onPointerLeave={() => setFocus(null)}>
                    <button type="button" aria-label={`Open ${one.name}`} onClick={() => pick(one.key)}>
                      <Mark folder={one} />
                      <span className="text">
                        <b className="cut">{one.name}</b>
                        <span className="cut">{whatOf(format, one)}</span>
                      </span>
                      {(one.added ?? 0) > 1e6 && <span className="space-more">+{format.bytes(one.added!)}</span>}
                      <span>{format.bytes(one.bytes)}</span>
                    </button>
                  </li>
                ))}
          </ul>
        </>
      )}
    </Frame>
  );
}
