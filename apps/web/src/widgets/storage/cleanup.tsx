import { Meter } from '../../dither/charts';
import { useFormat } from '../../format';
import { spanOf } from '../../state/boards';
import { opener, Tasks } from '../../ui/act';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, FootAct, Under } from '../parts';
import { useWaste } from './use-space';
import { CleanAll, Legend, shortName, useWasteTone, WasteRow } from './waste';

const ROWS = 4;
const NAMED = 3;
const ROOM = 1.45;
export default function Cleanup({ id, size }: FaceProps) {
  const format = useFormat();
  const { list, total, state, may } = useWaste();
  const toneOf = useWasteTone();
  const [w, h] = spanOf(size);
  const at = opener(id);
  if (!list.length)
    return (
      <Face icon="broom" title="Cleanup">
        {state !== 'loading' && <Empty>No unused data</Empty>}
      </Face>
    );
  const [value, unit] = format.parts.bytes(total);
  const types = [...Map.groupBy(list, ({ type }) => type).values()].map((same) => ({
    name: shortName(same[0]!),
    tone: toneOf(same[0]!.type),
    bytes: same.reduce((sum, { bytes }) => sum + bytes, 0),
  }));
  if (w === 1)
    return (
      <Face icon="broom" title="Cleanup">
        <Big value={value} unit={unit} />
        <Under>unused</Under>
        {may && (
          <FootAct>
            <CleanAll brief />
          </FootAct>
        )}
      </Face>
    );
  if (h === 1)
    return (
      <Face icon="broom" title="Cleanup">
        <Big value={value} unit={`${unit} unused`} />
        <Meter
          parts={types.map(({ bytes, tone }) => ({ value: bytes / Math.max(1, total * ROOM), tone }))}
          className="bar"
        />
        <Legend list={types.slice(0, NAMED).map(({ name, tone }) => [name, tone])} />
        <div className="corner-act">
          <CleanAll brief />
        </div>
      </Face>
    );
  return (
    <Face icon="broom" title="Cleanup" aside={may ? undefined : `${value} ${unit}`}>
      <Tasks rows={ROWS} foot={may}>
        {list.slice(0, ROWS).map((one) => (
          <WasteRow key={one.id} one={one} brief {...at(one.id, { name: 'cleanup' })} />
        ))}
      </Tasks>
      {may && (
        <FootAct>
          <CleanAll />
        </FootAct>
      )}
    </Face>
  );
}
