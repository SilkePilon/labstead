import { useFormat } from '../format';
import { pushView } from '../state/ui';
import { Icon } from '../ui/icon';
import { AppMark } from '../ui/logo';
import { statText, unitOf, useStats } from '../widgets/work/use-stats';
import { useMany } from './many';
import { Frame } from './Sheet';

export default function Stats() {
  const format = useFormat();
  const { groups, items, state } = useStats();
  const many = useMany(
    groups,
    'apps',
    ({ owner, stats }) => `${owner.name} ${stats.map(({ name }) => name).join(' ')}`,
  );
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="chart" size={18} />}
      title="Statistics"
      note={items.length ? format.plural(groups.length, 'app') : undefined}
      bar={many.bar}
    >
      <ul className="stat-apps">
        {many.list.map(({ id, owner, stats }) => (
          <li key={id}>
            <button
              type="button"
              className="stat-app"
              onClick={() => pushView(owner.app ? { name: 'app', id } : { name: 'plugin', id: owner.plugin })}
            >
              <AppMark name={owner.logo} label={owner.name} size={34} />
              <b className="cut">{owner.name}</b>
            </button>
            <div className="stat-list">
              {stats.map((stat) => (
                <button key={stat.id} type="button" onClick={() => pushView({ name: 'stat', id: stat.id })}>
                  <b className="tab">
                    {statText(stat, format)} <small>{unitOf(stat)}</small>
                  </b>
                  <span className="cut">{stat.name}</span>
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      {!items.length && state !== 'loading' && <p className="none">No statistics</p>}
      {many.end}
    </Frame>
  );
}
