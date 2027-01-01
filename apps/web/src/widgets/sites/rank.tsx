import { Meter } from '../../dither/charts';
import { useFormat } from '../../format';
import type { FaceProps } from '../kit';
import { Empty, Face } from '../parts';
import { type Ranked, useAudience } from './use-sites';

const ROWS = 4;
export default function Rank({ kind }: FaceProps) {
  const format = useFormat();
  const { countries, pages, state } = useAudience();
  const byCountry = kind === 'countries';
  const rows: Ranked[] = byCountry ? countries : pages;
  const head = byCountry
    ? ({ icon: 'globe', title: 'Countries', aside: `${rows.length} today` } as const)
    : ({ icon: 'file', title: 'Top pages', aside: 'Today' } as const);
  if (!rows.length)
    return (
      <Face {...head} aside={undefined}>
        {state !== 'loading' && <Empty>No visitors today</Empty>}
      </Face>
    );
  return (
    <Face {...head}>
      <ul className="rank tab" style={{ gridTemplateRows: `repeat(${ROWS}, 1fr)` }}>
        {rows.slice(0, ROWS).map(({ id, name, short, count }) => (
          <li key={id}>
            <span className="cut">{short ?? name}</span>
            <Meter value={count / rows[0]!.count} rows={3} />
            <b>{format.count(count)}</b>
          </li>
        ))}
      </ul>
    </Face>
  );
}
