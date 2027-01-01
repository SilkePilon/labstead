import { useFormat } from '../../format';
import { opener } from '../../ui/act';
import { Logo } from '../../ui/logo';
import type { FaceProps } from '../kit';
import { Empty, Face } from '../parts';
import { type Stat, statText, unitText, useStats } from './use-stats';

export default function Stats({ id, size, source, kind }: FaceProps) {
  const format = useFormat();
  const { groups, state } = useStats();
  const at = opener(id);
  const single = kind === 'appstats';
  const group = single ? groups.find((one) => one.id === source) : undefined;
  const app = group?.owner;
  const room = size === '2x2' ? 10 : 4;
  const cells: { stat: Stat; label: string; logo?: string }[] = single
    ? (group?.stats ?? []).map((stat) => ({ stat, label: stat.name }))
    : groups.flatMap(({ owner, stats }) => (stats[0] ? [{ stat: stats[0], label: owner.name, logo: owner.logo }] : []));
  const head = app?.logo
    ? { icon: <Logo name={app.logo} label={app.name} size={18} />, className: 'app-face' }
    : { icon: 'chart' as const };
  const title = app?.name ?? 'Statistics';
  if (!cells.length)
    return (
      <Face {...head} title={title}>
        {state !== 'loading' && <Empty>No statistics</Empty>}
      </Face>
    );
  return (
    <Face {...head} title={title} aside={cells.length > room ? `${room} of ${cells.length}` : undefined}>
      <ul className="cells" style={{ gridTemplateRows: `repeat(${room / 2}, minmax(0, 1fr))` }}>
        {cells.slice(0, room).map(({ stat, label, logo }) => {
          const { from, go } = at(stat.id, { name: 'stat', id: stat.id });
          return (
            <li key={stat.id} data-from={from}>
              <button
                type="button"
                aria-label={`Open ${label}`}
                onClick={(event) => {
                  event.stopPropagation();
                  go();
                }}
              >
                <span className="cut">
                  {logo && <Logo name={logo} label={label} size={14} />} {label}
                </span>
                <b className="tab">{statText(stat, format)}</b>
                <small className="cut">{single ? '' : unitText(stat)}</small>
              </button>
            </li>
          );
        })}
      </ul>
    </Face>
  );
}
