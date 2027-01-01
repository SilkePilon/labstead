import { Meter } from '../../dither/charts';
import type { FaceProps } from '../kit';
import { AMBER } from '../machines/lib';
import { Empty, Face } from '../parts';
import { useQuotas } from './quotas';

const ROWS = 4;
export default function Limits(_: FaceProps) {
  const { list, near, limit, state } = useQuotas();
  return (
    <Face
      icon="hourglass"
      title="Usage limits"
      aside={list.length ? (near ? `${near} near the limit` : 'None near the limit') : undefined}
    >
      {list.length ? (
        <ul className="rank wide-names tab" style={{ gridTemplateRows: `repeat(${ROWS}, 1fr)` }}>
          {list.slice(0, ROWS).map(({ id, name, used }) => (
            <li key={id}>
              <span className="cut">{name}</span>
              <Meter value={used / 100} tone={used >= limit ? AMBER : undefined} rows={3} />
              <b>{Math.round(used)}%</b>
            </li>
          ))}
        </ul>
      ) : (
        state !== 'loading' && <Empty>No usage limits</Empty>
      )}
    </Face>
  );
}
