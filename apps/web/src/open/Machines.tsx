import { useMemo, useState } from 'react';
import { Meter } from '../dither/charts';
import { useFormat } from '../format';
import { useItems } from '../live/hooks';
import { type Machine, share, totalsOf, whole } from '../live/lab';
import { pushView } from '../state/ui';
import { Icon } from '../ui/icon';
import { ItemMark } from '../ui/mark';
import { Find } from '../ui/tabs';
import { machineWords, nestsOf } from '../widgets/machines/lib';
import { Frame } from './Sheet';

const MANY = 10;
function Row({ machine, inside }: { machine: Machine; inside: boolean }) {
  const format = useFormat();
  const on = machine.state === 'online';
  const facts = [
    machine.temperature === undefined ? '' : format.temperature(machine.temperature),
    machine.power === undefined ? '' : format.power(machine.power),
  ].filter(Boolean);
  const plain =
    machine.type === 'virtual' ? 'Virtual machine' : machine.type === 'container' ? 'Container machine' : 'Online';
  const parts = [
    ['CPU', on ? machine.cpu : undefined],
    ['Memory', on ? share(machine.memoryUsed, machine.memorySize) : undefined],
    ['Disk', share(machine.diskUsed, machine.diskSize)],
  ] as const;
  return (
    <button
      type="button"
      className={inside ? 'guest' : undefined}
      data-off={!on || undefined}
      onClick={() => pushView({ name: 'machine', id: machine.id })}
    >
      <ItemMark item={machine} size={inside ? 32 : 42} />
      <span className="machine-name">
        <b className="cut">{machine.name}</b>
        <span className={`cut tab${machine.state === 'offline' ? ' bad' : ''}`}>
          {on ? facts.join(', ') || plain : machineWords[machine.state]}
        </span>
      </span>
      {parts.map(([label, value]) => (
        <span key={label} className="mini">
          <span>
            {label} <b className="tab">{whole(value)}</b>
          </span>
          <Meter value={(value ?? 0) / 100} rows={4} />
        </span>
      ))}
    </button>
  );
}
export default function Machines() {
  const format = useFormat();
  const { items, state } = useItems('machine');
  const [find, setFind] = useState('');
  const totals = totalsOf(items);
  const words = find.trim().toLowerCase();
  const offline = items.filter((machine) => machine.state === 'offline').length;
  const online = items.filter((machine) => machine.state === 'online').length;
  const nests = useMemo(() => {
    const fits = (machine: Machine) =>
      `${machine.name} ${machine.model ?? ''} ${machine.os ?? ''} ${machine.ips?.join(' ') ?? ''}`
        .toLowerCase()
        .includes(words);
    return nestsOf(items).flatMap(({ machine, guests }) => {
      const own = fits(machine);
      const inside = own ? guests : guests.filter(fits);
      return own || inside.length ? [{ machine, guests: inside }] : [];
    });
  }, [items, words]);
  const facts = [
    totals.threads ? format.plural(totals.threads, 'thread') : '',
    totals.memorySize ? `${format.memory(totals.memorySize)} memory` : '',
  ];
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="server" size={18} />}
      title="Machines"
      note={
        items.length ? (
          <>
            {offline > 0 && <span className="bad">{offline} offline, </span>}
            {[`${online} online`, ...facts].filter(Boolean).join(', ')}
          </>
        ) : undefined
      }
      bar={items.length > MANY && <Find label="Search machines" value={find} onValueChange={setFind} />}
    >
      <div className="machines">
        {nests.flatMap(({ machine, guests }) => [
          <Row key={machine.id} machine={machine} inside={false} />,
          ...guests.map((guest) => <Row key={guest.id} machine={guest} inside />),
        ])}
      </div>
      {!nests.length && state !== 'loading' && (
        <p className="none">{find ? `No results for “${find}”` : 'No machines found'}</p>
      )}
    </Frame>
  );
}
