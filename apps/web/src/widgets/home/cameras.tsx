import { useState } from 'react';
import { Bars } from '../../dither/charts';
import { HOUR, useFormat, useMinute } from '../../format';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Pair, Under } from '../parts';
import { useCameras } from './use-cameras';

const TYPES = 2;
export default function Cameras({ size }: FaceProps) {
  const format = useFormat();
  useMinute();
  const { list, state, offline, latest, types, total, known, hours, from } = useCameras();
  const [hover, setHover] = useState<number | null>(null);
  const small = size === '1x1';
  const head = { icon: 'video', title: 'Cameras' } as const;
  if (!list.length) return <Face {...head}>{state !== 'loading' && <Empty>No cameras found</Empty>}</Face>;
  const shown = small ? hours.slice(-12) : hours;
  const at = hover === null ? null : hours[hover]!;
  const lost = offline[0] && (offline.length === 1 ? `${offline[0].name} offline` : `${offline.length} offline`);
  const last = latest?.detectedAt === undefined ? undefined : format.ago(latest.detectedAt);
  if (!known)
    return (
      <Face {...head}>
        <Big value={list.length - offline.length} unit="online" />
        <Under tone={offline.length ? 'bad' : undefined}>{lost ?? 'All online'}</Under>
      </Face>
    );
  return (
    <Face
      {...head}
      aside={
        small ? undefined : hover !== null ? (
          `From ${format.clock(from + hover * HOUR)}`
        ) : lost ? (
          <span className="bad">{lost}</span>
        ) : (
          last
        )
      }
    >
      <Big value={at ?? total} unit={small ? undefined : at === null ? 'detections' : undefined} />
      {small ? (
        <Under tone={lost ? 'bad' : undefined}>{lost ?? 'detections today'}</Under>
      ) : (
        <div className="pairs">
          {types.slice(0, TYPES).map(([type, count]) => (
            <Pair key={type} label={type} value={count} />
          ))}
        </div>
      )}
      <Bars
        className={small ? 'days short' : 'days'}
        stacks={shown.map((value, i) => ({ key: String(i), parts: [{ value, tone: 'tint' }] }))}
        hover={small ? null : hover}
        onHover={small ? undefined : setHover}
      />
    </Face>
  );
}
