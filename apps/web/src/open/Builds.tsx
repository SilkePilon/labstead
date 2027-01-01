import { type Ref, useState } from 'react';
import { Bars } from '../dither/charts';
import { useFormat, useMinute } from '../format';
import { type AnyItem, actionsFor } from '../live/kinds';
import { pushView } from '../state/ui';
import { ActionAct, Chip, Task, Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { SourceLogo } from '../widgets/git/marks';
import { type Pipeline, useBuilds } from '../widgets/git/use-builds';
import { Frame } from './Sheet';
import './git.css';

const RUNS = 16;
const LEAST = 8;
const RED = '#e05a65';
const GREY = '#7c838b';
function Row({ pipeline, count, ref }: { pipeline: Pipeline; count: number; ref?: Ref<HTMLLIElement> }) {
  const format = useFormat();
  const [hover, setHover] = useState<number | null>(null);
  const [first] = pipeline.runs;
  if (!first) return null;
  const runs = pipeline.runs.slice(0, count).reverse();
  const at = hover === null ? undefined : runs[hover];
  const shown = at ?? first;
  const bad = shown.state === 'failed';
  const offer = actionsFor(first as unknown as AnyItem).find(
    ({ id }) => id === (first.state === 'running' ? 'cancel' : first.state === 'failed' ? 'retry' : ''),
  );
  const when = shown.startedAt ? format.past(shown.startedAt) : '';
  const word = {
    failed: shown.problem ?? 'Failed',
    succeeded: `Passed ${shown.took ? `in ${format.lasted(shown.took)}` : ''}`.trim(),
    running: 'Running…',
    scheduled: 'Waiting for a runner',
  }[shown.state];
  return (
    <Task
      ref={ref}
      go={() => pushView({ name: 'build', id: first.id })}
      lead={<Chip icon="build" />}
      title={pipeline.name}
      tone={bad && !at ? 'bad' : undefined}
      note={`${word}${when && `, ${when}`}`}
      side={
        <span className="going build-side">
          <Bars
            className="build-runs"
            hover={hover}
            onHover={setHover}
            stacks={[
              ...Array.from({ length: count - runs.length }, (_, i) => ({ key: `none-${i}`, parts: [] })),
              ...runs.map((build) => ({
                key: build.id,
                parts: [
                  {
                    value: Math.max(build.took ?? 0, 5000),
                    tone: build.state === 'failed' ? RED : build.state === 'succeeded' ? 'tint' : GREY,
                  },
                ],
              })),
            ]}
          />
        </span>
      }
      act={
        offer ? (
          <ActionAct action={offer} on={first} main={offer.id === 'retry'} />
        ) : (
          <span className="build-none" aria-hidden />
        )
      }
    />
  );
}
export default function Builds() {
  useMinute();
  const { pipelines, state, failing, list } = useBuilds();
  const bad = new Set(failing);
  const sorted = [...pipelines].sort((a, b) => Number(bad.has(b)) - Number(bad.has(a)));
  const count = Math.min(RUNS, Math.max(LEAST, ...pipelines.map(({ runs }) => runs.length)));
  return (
    <Frame
      loading={state === 'loading'}
      lead={<SourceLogo item={list[0]} icon="build" />}
      title="Builds"
      note={
        failing.length ? <span className="bad">{failing.length} failed</span> : list.length ? 'All passing' : undefined
      }
    >
      <Tasks open>
        {sorted.map((pipeline) => (
          <Row key={pipeline.id} pipeline={pipeline} count={count} />
        ))}
      </Tasks>
      {!list.length && state !== 'loading' && (
        <p className="none">{state === 'lost' ? 'No connection' : 'No builds yet'}</p>
      )}
      {list.length > 0 && (
        <p className="note runs-note">
          <Icon name="clock" size={15} /> Duration of the last {count} runs, latest on the right
        </p>
      )}
    </Frame>
  );
}
