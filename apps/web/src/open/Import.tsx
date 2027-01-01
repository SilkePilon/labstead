import { useDoc } from '../live/hooks';
import { ImportCard } from '../setup/Importing';
import { pushView, type View } from '../state/ui';
import { Icon } from '../ui/icon';
import { AppMark } from '../ui/logo';
import { Frame } from './Sheet';

export default function Import({ id }: View) {
  const offers = useDoc('discovery')?.imports ?? [];
  const offer = offers.find((one) => one.id === id);
  if (offer)
    return (
      <Frame lead={<Icon name="download" size={18} />} title={`Import from ${offer.name}`} note={offer.about}>
        <ImportCard offer={offer} />
      </Frame>
    );
  return (
    <Frame lead={<Icon name="download" size={18} />} title="Import">
      <ul className="import-list">
        {offers.map((one) => (
          <li key={one.id}>
            <button type="button" onClick={() => pushView({ name: 'import', id: one.id })}>
              <AppMark name={one.logo} label={one.name} size={38} />
              <span className="text">
                <b className="cut">{one.name}</b>
                <span className="cut">{one.about}</span>
              </span>
              <span className="quiet">{one.done ? 'Imported' : one.ready ? 'Detected' : 'With a file'}</span>
              <Icon name="forward" size={15} />
            </button>
          </li>
        ))}
      </ul>
      {!offers.length && <p className="none">Nothing to import</p>}
    </Frame>
  );
}
