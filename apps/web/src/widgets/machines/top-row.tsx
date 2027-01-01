import { Meter } from '../../dither/charts';
import { useFormat } from '../../format';
import { Task, type TaskProps } from '../../ui/act';
import { ItemMark } from '../../ui/mark';
import { AMBER } from './lib';
import type { Eater } from './use-top';

export function TopRow({
  one,
  by,
  peak,
  over,
  from,
  size,
  ...rest
}: { one: Eater; by: 'memory' | 'cpu'; peak: number; over: boolean; from?: string; size?: number } & Pick<
  TaskProps,
  'go' | 'ref'
>) {
  const format = useFormat();
  const bad = by === 'memory' && over;
  const cores = one.cpu * 100;
  return (
    <Task
      {...rest}
      lead={<ItemMark item={one.app} size={size} from={from} calm />}
      title={one.app.name}
      side={
        <span className="going limit">
          <span className="limit-bar">
            <Meter value={one[by] / peak} rows={3} tone={bad ? AMBER : undefined} />
            {by === 'memory' && one.line > 0 && <i style={{ left: `${Math.min(100, (one.line / peak) * 100)}%` }} />}
          </span>
          <b className={bad ? 'warn-text' : ''}>
            {by === 'cpu' ? `${cores < 100 ? cores.toFixed(1) : Math.round(cores)}%` : format.memory(one.memory)}
          </b>
        </span>
      }
    />
  );
}
