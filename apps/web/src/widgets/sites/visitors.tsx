import { useFormat } from '../../format';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Foot, Under } from '../parts';
import { Planet } from './planet';
import { useAudience } from './use-sites';

export default function Visitors({ size }: FaceProps) {
  const format = useFormat();
  const { list, state, countries, today, online } = useAudience();
  if (!list.length)
    return (
      <Face icon="earth" title="Visitors">
        {state !== 'loading' && <Empty>No sites found</Empty>}
      </Face>
    );
  const text = today === undefined ? '–' : format.count(today);
  if (size === '1x1')
    return (
      <Face icon="earth" title={today === undefined ? 'Visitors' : text} className="scene">
        <Planet
          key={size}
          countries={countries}
          className="fill"
          place={(w, h) => ({ cx: w * 0.5, cy: h * 0.6, r: Math.min(w * 0.4, h * 0.34) })}
        />
      </Face>
    );
  if (size === '2x1')
    return (
      <Face icon="earth" title="Visitors" className="scene">
        <Planet
          key={size}
          countries={countries}
          className="fill"
          place={(w, h) => ({ cx: w * 0.77, cy: h * 0.62, r: h * 0.5 })}
        />
        {today !== undefined && <Big value={text} />}
        {today !== undefined && <Under>visitors today</Under>}
        <Foot left={online === undefined ? undefined : `${format.count(online)} online now`} />
      </Face>
    );
  return (
    <Face
      icon="earth"
      title="Visitors"
      aside={online === undefined ? undefined : `${format.count(online)} online`}
      className="scene"
    >
      <Planet
        key={size}
        countries={countries}
        className="fill"
        place={(w, h) => ({ cx: w * 0.5, cy: h * 0.52, r: Math.min(w * 0.4, h * 0.36) })}
      />
      <p className="foot tab">
        <span>
          {today !== undefined && (
            <>
              <b>{text}</b> today
            </>
          )}
        </span>
        {countries.length > 0 && <span>{countries.length === 1 ? '1 country' : `${countries.length} countries`}</span>}
      </p>
    </Face>
  );
}
