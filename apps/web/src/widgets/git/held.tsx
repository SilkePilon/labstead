import { useCall } from '../../live/hooks';
import { opener, Task, Tasks } from '../../ui/act';
import { Step } from '../../ui/step';
import { Mark, NeedIcons } from '../../updates/Marks';
import { needs } from '../../updates/needs';
import { usePlan } from '../../updates/plan';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Under } from '../parts';

const MARKS = 4;
export default function Held({ id, size }: FaceProps) {
  const { other, stuck, state } = usePlan();
  const service = useCall('updates.others', other ? {} : null).data?.find((one) => one.id === other);
  const small = size === '1x1';
  const at = opener(id);
  if (other)
    return (
      <Face icon="hourglass" title={small ? 'Blocked' : 'Blocked updates'}>
        <Big value="Paused" size={26} />
        <Under>{service ? `${service.name} is active` : 'Another service is active'}</Under>
      </Face>
    );
  const first = stuck[0];
  if (small)
    return (
      <Face icon="hourglass" title="Blocked">
        <Big value={state === 'loading' ? '–' : stuck.length} unit={stuck.length === 1 ? 'update' : 'updates'} />
        <Under>
          {first
            ? first.needs[0]
              ? (needs[first.needs[0]].short ?? needs[first.needs[0]].name)
              : first.verdict
            : 'None blocked'}
        </Under>
        <div className="marks">
          {stuck.slice(0, MARKS).map((one) => (
            <Mark key={one.id} target={one.target} size={30} />
          ))}
        </div>
      </Face>
    );
  return (
    <Face icon="hourglass" title="Blocked updates" aside={stuck.length || undefined}>
      <Tasks rows={2}>
        {stuck.slice(0, 2).map((one) => {
          const { from, go } = at(one.id, { name: 'updates', id: one.id });
          return (
            <Task
              key={one.id}
              go={go}
              lead={<Mark target={one.target} size={36} from={from} />}
              title={one.target.name}
              note={<Step from={one.installed} to={one.available} />}
              side={<NeedIcons list={one.needs} />}
            />
          );
        })}
      </Tasks>
      {!stuck.length && state !== 'loading' && <Empty>None blocked</Empty>}
    </Face>
  );
}
