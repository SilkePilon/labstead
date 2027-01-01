import type { SpaceUnused, Task as Work } from '@labstead/protocol';
import { useFormat } from '../../format';
import { run } from '../../live/call';
import { finished } from '../../open/ask';
import { useTint } from '../../state/look';
import { Act, Chip, Task, type TaskProps } from '../../ui/act';
import type { IconName } from '../../ui/icon';
import { useWaste } from './use-space';

const looks: Record<string, { icon: IconName; tone: string; name?: string }> = {
  media: { icon: 'film', tone: 'tint', name: 'Media' },
  downloads: { icon: 'download', tone: '#8d7ce0', name: 'Downloads' },
  images: { icon: 'package', tone: '#5fb98d', name: 'Images' },
  volumes: { icon: 'database', tone: '#d9704a', name: 'Volumes' },
  cache: { icon: 'layers', tone: '#e5a95e', name: 'Build cache' },
  packages: { icon: 'box', tone: '#c98bb9', name: 'Packages' },
  crashes: { icon: 'bug', tone: '#e05a65', name: 'Crash dumps' },
  logs: { icon: 'terminal', tone: '#7c838b', name: 'Logs' },
  other: { icon: 'file', tone: '#565c63' },
};
const lookOf = (type: string) => looks[type] ?? looks.other!;
export const shortName = ({ type, name }: SpaceUnused) => lookOf(type).name ?? name;
export function useWasteTone() {
  const tint = useTint();
  return (type: string) => {
    const { tone } = lookOf(type);
    return tone === 'tint' ? tint : tone;
  };
}

async function clean(ids: string[], bytes: number) {
  const tasks = (await run('space.clean', { ids, bytes })) as Work[];
  await Promise.all(tasks.map(({ id }) => finished(id)));
}
export function CleanAll({ brief }: { brief?: boolean }) {
  const format = useFormat();
  const { ready, total, going, may, again } = useWaste();
  if (!may) return null;
  const work = async () => {
    await clean(
      ready.map(({ id }) => id),
      total,
    );
    await again();
  };
  if (!total)
    return (
      <button type="button" className={brief ? 'act' : 'act main'} disabled>
        {going.size ? 'Deleting…' : brief ? 'Delete all' : 'No unused data'}
      </button>
    );
  return (
    <Act
      id="clean-all"
      label={brief ? 'Delete all' : `Delete ${format.bytes(total)}`}
      done="Deleted"
      main={!brief}
      sure
      start={work}
    />
  );
}
export function WasteRow({
  one,
  brief,
  from,
  size,
  ...rest
}: { one: SpaceUnused; brief?: boolean; from?: string; size?: number } & Pick<TaskProps, 'go' | 'ref'>) {
  const format = useFormat();
  const { may, again } = useWaste();
  const note = [one.reason, one.returns && one.type !== 'packages' ? 'Can be downloaded again' : '']
    .filter(Boolean)
    .join('. ');
  return (
    <Task
      {...rest}
      lead={<Chip icon={lookOf(one.type).icon} from={from} size={size} />}
      title={one.name}
      note={brief ? format.bytes(one.bytes) : note}
      side={brief ? undefined : format.bytes(one.bytes)}
      act={
        may ? (
          <Act
            id={`clean-${one.id}`}
            label="Delete"
            done="Deleted"
            sure
            start={() => clean([one.id], one.bytes).then(again)}
          />
        ) : undefined
      }
    />
  );
}
export const Legend = ({ list }: { list: [name: string, tone: string][] }) => (
  <ul className="kinds">
    {list.map(([name, tone]) => (
      <li key={name}>
        <i style={{ background: tone }} />
        <span className="cut">{name}</span>
      </li>
    ))}
  </ul>
);
