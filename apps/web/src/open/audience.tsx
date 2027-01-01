import { Meter } from '../dither/charts';
import { useFormat } from '../format';
import { Planet } from '../widgets/sites/planet';
import type { Ranked } from '../widgets/sites/use-sites';

const COUNTRIES = 9;
const PAGES = 20;
export function Globe({ countries, children }: { countries: readonly Ranked[]; children: React.ReactNode }) {
  const format = useFormat();
  return (
    <div className="visit-view">
      <Planet
        near
        countries={countries}
        className="visit-globe"
        place={(w, h) => ({ cx: w / 2, cy: h / 2, r: Math.min(w, h) * 0.45 })}
      />
      <div>
        {children}
        {countries.length > 0 && (
          <ul className="bars-list tab">
            {countries.slice(0, COUNTRIES).map(({ id, name, count }) => (
              <li key={id}>
                <span className="cut">{name}</span>
                <b>{format.count(count)}</b>
                <Meter value={count / countries[0]!.count} rows={2} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
export function TopPages({ pages, single }: { pages: readonly Ranked[]; single?: boolean }) {
  const format = useFormat();
  if (!pages.length) return null;
  return (
    <>
      <h3 className="sub">Top pages today</h3>
      <ul className="bars-list tab">
        {pages.slice(0, PAGES).map(({ id, name, count, note }) => (
          <li key={id}>
            <span className="cut">{single ? name : `${name}, ${note}`}</span>
            <b>{format.count(count)}</b>
            <Meter value={count / pages[0]!.count} rows={2} />
          </li>
        ))}
      </ul>
    </>
  );
}
