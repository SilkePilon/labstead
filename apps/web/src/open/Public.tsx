import { useFormat, useMinute } from '../format';
import { pushView } from '../state/ui';
import { Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { OpenRow } from '../widgets/sites/public-row';
import { usePublic } from '../widgets/sites/use-public';
import { useMany } from './many';
import { Frame } from './Sheet';

export default function Public() {
  const format = useFormat();
  useMinute();
  const { list, idle, closable, state } = usePublic();
  const many = useMany(list, 'apps', ({ name, routes }) => `${name} ${routes.map(({ host }) => host).join(' ')}`);
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="lock" size={18} />}
      title="Public apps"
      note={
        list.length
          ? `${format.plural(list.length, 'app')} reachable from the internet${idle.length ? `, ${idle.length} unused` : ''}`
          : undefined
      }
      bar={many.bar}
    >
      <Tasks open>
        {many.list.map((one) => (
          <OpenRow
            key={one.id}
            one={one}
            closable={closable(one)}
            full
            go={() => pushView(one.app ? { name: 'app', id: one.app } : { name: 'route', id: one.routes[0]!.id })}
          />
        ))}
      </Tasks>
      {!list.length && state !== 'loading' && <p className="none">No public apps</p>}
      {many.end}
    </Frame>
  );
}
