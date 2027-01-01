import { spanOf } from '../../state/boards';
import { opener, Tasks } from '../../ui/act';
import type { FaceProps } from '../kit';
import { Empty, Face } from '../parts';
import { TunnelRow, useTunnels } from './tunnel-row';

export default function Tunnels({ id, size }: FaceProps) {
  const { list, down, state } = useTunnels();
  const at = opener(id);
  const head = { icon: 'globe', title: 'Tunnels' } as const;
  if (!list.length) return <Face {...head}>{state !== 'loading' && <Empty>No tunnels</Empty>}</Face>;
  const rows = spanOf(size)[1] === 2 ? 5 : 2;
  return (
    <Face {...head} aside={down ? <span className="bad">{down} down</span> : undefined}>
      <Tasks rows={rows}>
        {list.slice(0, rows).map((tunnel) => (
          <TunnelRow key={tunnel.id} tunnel={tunnel} {...at(tunnel.id, { name: 'tunnel', id: tunnel.id })} />
        ))}
      </Tasks>
    </Face>
  );
}
