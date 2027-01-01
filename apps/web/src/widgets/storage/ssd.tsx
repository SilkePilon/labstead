import { Meter } from '../../dither/charts';
import { Icon } from '../../ui/icon';
import { MachineLogo } from '../../ui/logo';
import type { FaceProps } from '../kit';
import { AMBER } from '../machines/lib';
import { upperFirst } from '../machines/words';
import { Big, Empty, Face, Foot, Under } from '../parts';
import { typeOf, useDisks } from './use-disks';

const words = { healthy: 'Healthy', rebuilding: 'Rebuilding', degraded: 'Degraded', failed: 'Failed' } as const;
export default function Ssd({ source }: FaceProps) {
  const { all, state } = useDisks();
  const one = all.find(({ disk }) => disk.id === source);
  if (!one)
    return (
      <Face icon="drive" title="Disk">
        {state !== 'loading' && <Empty>{source ? 'Disk not found' : 'No disk selected'}</Empty>}
      </Face>
    );
  const { disk, machine, life, worn, bad, end } = one;
  return (
    <Face
      icon={machine ? <MachineLogo machine={machine} /> : <Icon name="drive" size={14} weight={1.9} />}
      title={one.name}
      className="app-face"
    >
      {life === undefined ? (
        <>
          <Big value={disk.state ? words[disk.state] : '–'} size={28} tone={bad ? 'bad' : undefined} />
          <Under>{disk.problem ?? upperFirst(typeOf(disk))}</Under>
        </>
      ) : (
        <>
          <Big value={Math.round(life)} unit="% left" />
          <Meter value={life / 100} tone={worn ? AMBER : undefined} className="bar" />
          <Foot
            left={
              <span className={bad ? 'bad' : worn ? 'warn-text' : ''}>
                {bad
                  ? (disk.problem ?? words[disk.state!])
                  : end
                    ? end.startsWith('After')
                      ? end
                      : `Until ${end}`
                    : upperFirst(typeOf(disk))}
              </span>
            }
          />
        </>
      )}
    </Face>
  );
}
