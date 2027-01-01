import { useMemo, useRef, useState } from 'react';
import { Bars, Dither, useTone } from '../../dither/charts';
import { mix, type Paint, toHex } from '../../dither/engine';
import { makeHole } from '../../dither/hole';
import { HOUR, useFormat } from '../../format';
import type { FaceProps } from '../kit';
import { Big, Empty, Under } from '../parts';
import { SourceFace } from '../source';
import { Pause } from './pause';
import { type AdblockNow, useAdblock } from './use-adblock';

const whole = (count: number) => Math.round(count).toLocaleString('en-US');
const TILE = [21, 23, 24] as const;
export const useQuiet = () => toHex(mix(useTone(), TILE, 0.42));
function Hole({ now }: { now: AdblockNow }) {
  const format = useFormat();
  const tone = useTone();
  const { paused, queries, share, down, sources, until } = now;
  const quiet = paused || down;
  const latest = useRef({ quiet, tone });
  latest.current = { quiet, tone };
  const hole = useMemo(
    () =>
      makeHole((width, height) => {
        const { quiet: off, tone: ink } = latest.current;
        return {
          tone: ink,
          cx: width * 0.5,
          cy: height * 0.47,
          scale: Math.min(width * 0.0667, height * 0.0685),
          tilt: 0.2,
          roll: -0.2,
          power: off ? 0.42 : 1,
          pace: off ? 0.2 : 1,
        };
      }),
    [],
  );
  const paint = useMemo<Paint>(() => (frame, tick) => hole(frame, tick), [hole, quiet, tone.join()]);
  return (
    <SourceFace
      icon="shield"
      title="Ad blocking"
      only={sources.only}
      className="scene"
      aside={
        down ? undefined : paused ? (until ? `Until ${format.clock(until)}` : 'Paused') : `${whole(queries)} queries`
      }
    >
      <Dither paint={paint} live className="fill" />
      <div className="scene-foot">
        <p className="tab">
          <b>{down ? 'Down' : share === undefined ? '–' : `${paused ? 0 : share}%`}</b>
          {!down && <span className="cut">{paused ? 'Blocking paused' : 'blocked'}</span>}
        </p>
        <Pause now={now} />
      </div>
    </SourceFace>
  );
}
export const stacksOf = (hours: AdblockNow['hours'], quiet: string) =>
  hours.map(({ total, blocked }, i) => ({
    key: String(i),
    parts: [
      { value: blocked, tone: 'tint' },
      { value: Math.max(0, total - blocked), tone: quiet },
    ],
  }));
function Lookups({ now, small }: { now: AdblockNow; small: boolean }) {
  const format = useFormat();
  const quiet = useQuiet();
  const [hover, setHover] = useState<number | null>(null);
  const { paused, queries, down, sources, hours, from, until } = now;
  const hour = hover === null || small ? null : hours[hover]!;
  const share = hour ? (hour.total ? Math.round((hour.blocked / hour.total) * 100) : 0) : paused ? 0 : now.share;
  const aside = hour
    ? `${format.clock(from + hover! * HOUR)}, ${whole(hour.total)} queries`
    : paused
      ? until
        ? `Until ${format.clock(until)}`
        : 'Paused'
      : `${whole(queries)} queries`;
  return (
    <SourceFace icon="shield" title="Ad blocking" only={sources.only} aside={small || down ? undefined : aside}>
      {down ? <Big value="Down" size={36} tone="bad" /> : <Big value={share ?? '–'} unit={small ? '%' : '% blocked'} />}
      {small ? (
        !down && <Under>{paused ? 'Paused' : 'blocked'}</Under>
      ) : (
        <div className="corner-act">
          <Pause now={now} />
        </div>
      )}
      <Bars
        className={small ? 'days short' : 'days'}
        stacks={stacksOf(small ? hours.slice(-12) : hours, quiet)}
        hover={small ? null : hover}
        onHover={small ? undefined : setHover}
      />
    </SourceFace>
  );
}
export default function Dns({ size }: FaceProps) {
  const now = useAdblock();
  if (!now.list.length)
    return (
      <SourceFace icon="shield" title="Ad blocking">
        {now.state !== 'loading' && <Empty>No ad blocking found</Empty>}
      </SourceFace>
    );
  return size === '2x2' ? <Hole now={now} /> : <Lookups now={now} small={size === '1x1'} />;
}
