import { Meter } from '../../dither/charts';
import { useFormat } from '../../format';
import { Chip, Task, type TaskProps } from '../../ui/act';
import { ItemMark } from '../../ui/mark';
import { AMBER } from '../machines/lib';
import { upperFirst } from '../machines/words';
import { typeOf, type Wearing } from './use-disks';

const words = { healthy: 'Healthy', rebuilding: 'Rebuilding', degraded: 'Degraded', failed: 'Failed' } as const;
export const DiskMark = ({ one, from, size }: { one: Wearing; from?: string; size?: number }) =>
  one.machine ? (
    <ItemMark item={one.machine} from={from} size={size} calm />
  ) : (
    <Chip icon="drive" from={from} size={size} />
  );
export function DiskRow({
  one,
  full,
  from,
  size,
  ...rest
}: { one: Wearing; full?: boolean; from?: string; size?: number } & Pick<TaskProps, 'go' | 'ref'>) {
  const format = useFormat();
  const { disk, life, worn, bad, end } = one;
  const facts = [
    one.detail,
    disk.size ? `${format.bytes(disk.size)} ${typeOf(disk)}` : upperFirst(typeOf(disk)),
    disk.problem ?? (disk.written ? `${format.bytes(disk.written)} written` : undefined),
  ];
  return (
    <Task
      {...rest}
      lead={<DiskMark one={one} from={from} size={size} />}
      title={one.name}
      note={full ? facts.filter(Boolean).join(', ') : undefined}
      tone={bad ? 'bad' : worn || disk.problem ? 'warn' : undefined}
      side={
        <span className="going">
          {life === undefined ? (
            <span className={bad ? 'bad' : ''}>{disk.state ? words[disk.state] : 'No health data'}</span>
          ) : (
            <>
              <Meter value={life / 100} rows={3} tone={worn ? AMBER : undefined} />
              <b>{Math.round(life)}%</b>
              {full && <span className="disk-end">{end ?? '–'}</span>}
            </>
          )}
          {full && <span>{disk.temperature === undefined ? '–' : format.temperature(disk.temperature)}</span>}
        </span>
      }
    />
  );
}
