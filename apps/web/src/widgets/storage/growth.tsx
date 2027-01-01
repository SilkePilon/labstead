import { Area } from '../../dither/charts';
import { useFormat } from '../../format';
import type { FaceProps } from '../kit';
import { fullText } from '../machines/words';
import { Big, Empty, Face } from '../parts';
import { useGrowth } from './use-growth';

const LEAST = 1e-6;
export default function Growth(_: FaceProps) {
  const format = useFormat();
  const { some, size, perDay, fullIn, values, top, ahead, state } = useGrowth();
  if (!some || perDay === undefined)
    return (
      <Face icon="grow" title="Growth">
        {state !== 'loading' && <Empty>{some ? 'Available after one day' : 'No disks found'}</Empty>}
      </Face>
    );
  const still = Math.abs(perDay) < size * LEAST;
  const [value, unit] = format.parts.bytes(Math.abs(perDay));
  return (
    <Face icon="grow" title="Growth" aside={still ? 'No growth' : fullText(fullIn)}>
      <Big value={still ? '0' : perDay < 0 ? `−${value}` : value} unit={`${still ? 'GB' : unit} per day`} />
      <Area values={values} top={top} forecast={ahead} className="ground growth" />
    </Face>
  );
}
