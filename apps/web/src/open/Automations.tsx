import type { Ref } from 'react';
import { Spans } from '../dither/spans';
import { useFormat, useMinute } from '../format';
import { useAction } from '../live/action';
import { ActionAct, Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { Switch } from '../ui/light';
import { Logo } from '../ui/logo';
import { useOffers } from '../widgets/machines/lib';
import type { Source } from '../widgets/source';
import { useWorkflows, type Workflow, WorkflowRow } from '../widgets/work/workflow-row';
import { useMany } from './many';
import { Frame } from './Sheet';

const RUNS = 28;
function Runs({ flow }: { flow: Workflow }) {
  const runs = [...(flow.runs ?? [])].sort((a, b) => a.at - b.at).slice(-RUNS);
  const first = RUNS - runs.length;
  if (!runs.length) return null;
  const marks = runs.flatMap(({ result }, i) =>
    result === 'failed' ? [{ at: (first + i + 0.5) / RUNS, bad: true }] : [],
  );
  return <Spans rows={[{ from: first / RUNS, marks }]} className="job-runs" />;
}
function Toggle({ flow }: { flow: Workflow }) {
  const offer = useOffers(flow).get(flow.enabled ? 'disable' : 'enable');
  const work = useAction(offer?.id ?? 'enable', flow);
  const busy = work.phase === 'asking' || work.phase === 'busy' || work.phase === 'approval';
  if (!offer) return null;
  return (
    <span title={work.fault} className="contents">
      <Switch
        checked={busy ? !flow.enabled : flow.enabled}
        disabled={busy}
        onCheckedChange={work.run}
        aria-label={flow.name}
      />
    </span>
  );
}
function Row({ flow, source, ref }: { flow: Workflow; source?: Source; ref?: Ref<HTMLLIElement> }) {
  const format = useFormat();
  const run = useOffers(flow).get('run');
  const failed = flow.enabled && flow.state === 'failed';
  return (
    <WorkflowRow
      ref={ref}
      flow={flow}
      source={source}
      full
      side={
        <span className="going">
          <Runs flow={flow} />
          {!failed && (
            <span className="job-next">
              {!flow.enabled ? 'Disabled' : flow.lastAt === undefined ? '–' : format.ago(flow.lastAt)}
            </span>
          )}
        </span>
      }
      act={
        <>
          {run && !failed && flow.enabled && <ActionAct action={run} on={flow} />}
          <Toggle flow={flow} />
        </>
      }
    />
  );
}
export default function Automations() {
  const format = useFormat();
  useMinute();
  const { list, failed, today, state, sources } = useWorkflows();
  const many = useMany(list, 'automations', ({ name, about = '' }) => `${name} ${about}`);
  const { only } = sources;
  return (
    <Frame
      loading={state === 'loading'}
      lead={only?.logo ? <Logo name={only.logo} label={only.name} size={24} /> : <Icon name="flow" size={18} />}
      title="Automations"
      note={
        failed.length ? (
          <span className="bad">{failed.length} failed</span>
        ) : today !== undefined ? (
          `${format.plural(today, 'run')} today${only ? ` in ${only.name}` : ''}`
        ) : list.length ? (
          'No failures'
        ) : undefined
      }
      bar={many.bar}
    >
      <Tasks open>
        {many.list.map((flow) => (
          <Row key={flow.id} flow={flow} source={sources.many ? sources.of(flow) : undefined} />
        ))}
      </Tasks>
      {!list.length && state !== 'loading' && <p className="none">No automations</p>}
      {many.end}
      {list.some(({ runs }) => runs?.length) && (
        <p className="note runs-note">
          <Icon name="clock" size={15} /> Last {format.plural(RUNS, 'run')}, latest on the right
        </p>
      )}
    </Frame>
  );
}
