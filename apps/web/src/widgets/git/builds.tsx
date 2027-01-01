import { useState } from 'react';
import { Bars } from '../../dither/charts';
import { useFormat } from '../../format';
import { type AnyItem, actionsFor } from '../../live/kinds';
import { ActionAct } from '../../ui/act';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Under } from '../parts';
import { SourceLogo } from './marks';
import { useBuilds } from './use-builds';

const RED = '#e05a65';
const GREY = '#7c838b';
const timeOf = (ms: number) => `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
export default function Builds({ size }: FaceProps) {
  const format = useFormat();
  const { list, state, failing, today, nameOf } = useBuilds();
  const [hover, setHover] = useState<number | null>(null);
  const small = size === '1x1';
  const shown = list.slice(0, small ? 12 : 24).reverse();
  const at = hover === null ? undefined : shown[hover];
  const first = failing[0]?.runs.find((build) => build.state === 'failed');
  const retry = first && actionsFor(first as unknown as AnyItem).find(({ id }) => id === 'retry');
  const running = list.filter((build) => build.state === 'running').length;
  const says =
    failing.length === 1 ? `${failing[0]!.name} failed` : failing.length ? `${failing.length} failed` : undefined;
  const calm = running ? `${running} running` : 'All passing';
  if (!list.length)
    return (
      <Face icon="build" title="Builds">
        {state !== 'loading' && <Empty>No builds yet</Empty>}
      </Face>
    );
  return (
    <Face
      icon={<SourceLogo item={list[0]} icon="build" size={17} />}
      title="Builds"
      aside={
        small ? undefined : at ? (
          `${nameOf(at)}, ${at.state === 'failed' ? 'failed' : at.state === 'running' ? 'running' : 'passed'}`
        ) : says ? (
          <span className="bad">{says}</span>
        ) : (
          calm
        )
      }
      className="app-face"
    >
      {at && !small ? (
        <Big value={at.took ? timeOf(at.took) : '–'} />
      ) : (
        <Big value={format.count(today)} unit="today" />
      )}
      {small ? (
        <Under tone={says ? 'bad' : undefined}>{says ?? calm}</Under>
      ) : (
        first &&
        retry && (
          <div className="corner-act">
            <ActionAct action={retry} on={first} label="Retry" />
          </div>
        )
      )}
      <Bars
        className={small ? 'days short' : 'days'}
        stacks={shown.map((build) => ({
          key: build.id,
          parts: [
            {
              value: Math.max(build.took ?? 0, 5000),
              tone: build.state === 'failed' ? RED : build.state === 'succeeded' ? 'tint' : GREY,
            },
          ],
        }))}
        hover={hover}
        onHover={setHover}
      />
    </Face>
  );
}
