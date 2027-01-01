import { Meter } from '../dither/charts';
import { useFormat, useMinute } from '../format';
import { pushView } from '../state/ui';
import { Task, Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { ItemMark } from '../ui/mark';
import { AMBER } from '../widgets/machines/lib';
import { periodText, resetText, useQuotas } from '../widgets/work/quotas';
import { useMany } from './many';
import { Frame } from './Sheet';

export default function Quotas() {
  const format = useFormat();
  useMinute();
  const { list, near, limit, state } = useQuotas();
  const many = useMany(list, 'limits', ({ name, plan = '' }) => `${name} ${plan}`);
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="hourglass" size={18} />}
      title="Usage limits"
      note={list.length ? (near ? `${near} near the limit` : 'None near the limit') : undefined}
      bar={many.bar}
    >
      <Tasks open>
        {many.list.map((quota) => (
          <Task
            key={quota.id}
            go={() => pushView({ name: 'quota', id: quota.id })}
            lead={<ItemMark item={quota} />}
            title={quota.name}
            note={[quota.plan, periodText(quota)?.toLowerCase(), resetText(quota, format)?.replace('R', 'r')]
              .filter(Boolean)
              .join(', ')}
            side={
              <span className="going">
                <Meter value={quota.used / 100} rows={3} tone={quota.used >= limit ? AMBER : undefined} />
                <b>{Math.round(quota.used)}%</b>
              </span>
            }
          />
        ))}
      </Tasks>
      {!list.length && state !== 'loading' && <p className="none">No usage limits</p>}
      {many.end}
    </Frame>
  );
}
