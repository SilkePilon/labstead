import { useFormat } from '../format';
import { pushView } from '../state/ui';
import { Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { TunnelRow, useTunnels } from '../widgets/network/tunnel-row';
import { Frame } from './Sheet';

export default function Tunnels() {
  const format = useFormat();
  const { list, down, state } = useTunnels();
  const count = format.plural(list.length, 'tunnel');
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="globe" size={18} />}
      title="Tunnels"
      note={list.length ? (down ? `${count}, ${down} down` : count) : undefined}
    >
      <Tasks open>
        {list.map((tunnel) => (
          <TunnelRow key={tunnel.id} tunnel={tunnel} go={() => pushView({ name: 'tunnel', id: tunnel.id })} />
        ))}
      </Tasks>
      {!list.length && state !== 'loading' && <p className="none">No tunnels</p>}
    </Frame>
  );
}
