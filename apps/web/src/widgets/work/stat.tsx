import { Area } from '../../dither/charts';
import { useFormat } from '../../format';
import { useSeries } from '../../live/series';
import { Logo } from '../../ui/logo';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Pair, Under } from '../parts';
import { type Stat, statText, unitText, useStats } from './use-stats';

const POINTS = 90;
function Shown({ stat, small, app }: { stat: Stat; small: boolean; app?: { name: string; logo?: string } }) {
  const format = useFormat();
  const { values } = useSeries('stat', stat.id, 'value', 'week', POINTS);
  const known = values.filter((value) => value !== null);
  const low = Math.min(...known);
  const spread = Math.max(...known) - low || 1;
  const raw = known.length > 1 ? stat.value - known[0]! : undefined;
  const moved = raw === undefined ? undefined : Number.isInteger(stat.value) ? Math.round(raw) : +raw.toFixed(1);
  const logo = stat.logo ?? app?.logo;
  return (
    <Face
      icon={logo ? <Logo name={logo} label={app?.name ?? stat.name} size={18} /> : 'chart'}
      title={app?.name ?? stat.name}
      className={logo ? 'app-face' : undefined}
      aside={small ? undefined : 'Last 7 days'}
    >
      <Big value={statText(stat, format)} unit={small ? undefined : unitText(stat)} />
      {small ? (
        <Under>{stat.unit ?? stat.name}</Under>
      ) : (
        moved !== undefined && (
          <div className="pairs">
            <Pair label="Change" value={moved > 0 ? `+${format.count(moved)}` : format.count(moved)} />
          </div>
        )
      )}
      {known.length > 1 && (
        <Area
          values={values.map((value) => (value === null ? null : value - low + spread * 0.3))}
          top={spread * 1.6}
          className={small ? 'ground low' : 'ground'}
        />
      )}
    </Face>
  );
}
export default function StatCard({ source, size }: FaceProps) {
  const { items, state, ownerOf } = useStats();
  const stat = source === undefined ? items[0] : items.find(({ id }) => id === source);
  if (stat) return <Shown key={stat.id} stat={stat} app={ownerOf(stat)} small={size === '1x1'} />;
  return (
    <Face icon="chart" title="Statistic">
      {state !== 'loading' && <Empty>Not found</Empty>}
    </Face>
  );
}
