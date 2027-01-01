import { useFormat, useMinute } from '../../format';
import { spanOf } from '../../state/boards';
import { ActionAct, opener, Tasks } from '../../ui/act';
import type { FaceProps } from '../kit';
import { useOffers } from '../machines/lib';
import { Big, Empty, FootAct, Under } from '../parts';
import { fitOf } from '../short';
import { SourceFace } from '../source';
import { useWorkflows, WorkflowRow } from './workflow-row';

export default function Automations({ id, size }: FaceProps) {
  const format = useFormat();
  useMinute();
  const { list, failed, today, state, sources } = useWorkflows();
  const [w, h] = spanOf(size);
  const at = opener(id);
  const broken = failed[0];
  const retry = useOffers(broken).get('run');
  const head = { icon: 'flow', title: 'Automations', only: sources.only } as const;
  if (!list.length) return <SourceFace {...head}>{state !== 'loading' && <Empty>No automations</Empty>}</SourceFace>;
  if (w === 1)
    return (
      <SourceFace {...head}>
        {broken ? (
          <Big value={failed.length} unit="failed" size={fitOf(failed.length, 'failed')} />
        ) : (
          <Big
            value={today === undefined ? list.filter(({ enabled }) => enabled).length : format.count(today)}
            unit={today === undefined ? 'active' : today === 1 ? 'run' : 'runs'}
          />
        )}
        <Under>{broken ? broken.name : today === undefined ? 'No failures' : 'today'}</Under>
        {broken && retry && (
          <FootAct>
            <ActionAct key={broken.id} action={retry} on={broken} label="Retry" done="Succeeded" />
          </FootAct>
        )}
      </SourceFace>
    );
  const count = h === 2 ? 5 : 2;
  return (
    <SourceFace
      {...head}
      aside={
        failed.length
          ? `${failed.length} failed`
          : today === undefined
            ? undefined
            : `${format.count(today)} runs today`
      }
    >
      <Tasks rows={count}>
        {list.slice(0, count).map((flow) => (
          <WorkflowRow
            key={flow.id}
            flow={flow}
            source={sources.many ? sources.of(flow) : undefined}
            {...at(flow.id, { name: 'automations' })}
          />
        ))}
      </Tasks>
    </SourceFace>
  );
}
