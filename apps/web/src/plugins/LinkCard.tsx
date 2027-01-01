import type { Connection, PluginEntry } from '@labstead/protocol';
import { type ReactNode, useMemo, useState } from 'react';
import { useFormat } from '../format';
import { run } from '../live/call';
import { Act, Go } from '../ui/act';
import { Card } from '../ui/card';
import { Big, Under } from '../widgets/parts';
import { KeyHelp, Line } from './Guide';
import { Connecting } from './KeyCard';
import { isUnplaced, type Target } from './target';
import { useConnect } from './use-connect';
import { useFound } from './use-plugins';
import { useSeek } from './use-seek';

const words: Record<Connection['state'], string> = {
  connected: 'Connected',
  connecting: 'Connecting…',
  waiting: 'Not connected',
  failed: 'No connection',
  refused: 'Key refused',
  off: 'Off',
};
const fullAddress = (inbox: string) => new URL(inbox, document.baseURI).href;
const parts = (print: string) => (/^[\da-f]{2}(:[\da-f]{2}){19,}$/i.test(print) ? print.replaceAll(':', '') : print);

function Changed({ id, changed }: { id: string; changed: NonNullable<Connection['changed']> }) {
  const what = changed.kind === 'ssh' ? 'SSH key' : 'Certificate';
  return (
    <div className="changed-trust">
      <dl>
        <dt>Before</dt>
        <dd>{parts(changed.before)}</dd>
        <dt>Now</dt>
        <dd>{parts(changed.now)}</dd>
      </dl>
      <p>Accept it only when {changed.place} was changed on purpose.</p>
      <Act
        id={`trust ${id}`}
        label={`Accept new ${what.toLowerCase()}`}
        done="Accepted"
        sure
        start={() => run('connections.trust', { id, place: changed.place, fingerprint: changed.now })}
      />
    </div>
  );
}

export function LinkCard({
  plugin,
  connection,
  several,
  onAdd,
  onClose,
}: {
  plugin: PluginEntry;
  connection?: Connection;
  several?: boolean;
  onAdd?: () => void;
  onClose?: () => void;
}) {
  const format = useFormat();
  const all = useFound();
  const found = useMemo(
    () => (connection || onClose ? undefined : all.find((one) => one.plugin === plugin.id && one.state === 'new')),
    [all, connection, onClose, plugin.id],
  );
  const target = useMemo<Target>(
    () => ({
      key: connection?.id ?? plugin.id,
      name: found?.name ?? (connection?.name || plugin.name),
      plugin,
      found,
      connection,
    }),
    [plugin, found, connection],
  );
  const [editing, setEditing] = useState(false);
  useSeek(isUnplaced(target) && !onClose ? [plugin.id] : []);
  const by = useConnect(target, () => {
    setEditing(false);
    onClose?.();
  });
  const fields = Object.keys(plugin.connect?.fields ?? {}).length > 0;
  const open = plugin.connect !== null && fields && (editing || !by.done) && !connection?.changed && !connection?.of;
  const frame = (big: string, note: ReactNode, rest?: ReactNode) => (
    <Card
      icon="link"
      title={several && connection ? connection.name : 'Connection'}
      area="wide"
      aside={open ? <KeyHelp target={target} address={by.place} beside /> : undefined}
    >
      <Big value={big} size={30} />
      <Under>{note}</Under>
      {rest && <div className="link-body">{rest}</div>}
    </Card>
  );
  const remove = connection && !connection.of && connection.from !== 'demo' && (
    <Act
      id={`disconnect ${connection.id}`}
      label="Disconnect"
      done="Disconnected"
      sure
      start={() => run('connections.remove', { id: connection.id })}
    />
  );
  if (connection?.changed)
    return frame(
      connection.changed.kind === 'ssh' ? 'SSH key changed' : 'Certificate changed',
      connection.changed.place,
      <Changed id={connection.id} changed={connection.changed} />,
    );
  if (open)
    return frame(
      connection
        ? editing
          ? 'Edit connection'
          : words[connection.state]
        : !['idle', 'done'].includes(by.step)
          ? 'Connecting…'
          : found
            ? 'Detected'
            : 'Not connected',
      connection?.fault ?? found?.address ?? plugin.what,
      <Connecting target={target} by={by} bare>
        <div className="link-tools">
          {editing && <Go label="Cancel" run={() => setEditing(false)} />}
          {!editing && onClose && <Go label="Cancel" run={onClose} />}
          {!editing && remove}
        </div>
      </Connecting>,
    );
  const about = [connection?.about, connection?.version && `version ${connection.version}`].filter(Boolean).join(', ');
  const note = about || (connection?.checked ? `Checked ${format.past(connection.checked)}` : 'No credentials needed');
  return frame(
    connection ? words[connection.state] : 'No credentials needed',
    connection?.fault ?? note.slice(0, 1).toUpperCase() + note.slice(1),
    connection && (fields || onAdd || connection.inbox) && !connection.of ? (
      <>
        {connection.inbox && (
          <div className="guide-command link-inbox">
            <b>Address for calls</b>
            <Line text={fullAddress(connection.inbox)} label="Copy address for calls" />
          </div>
        )}
        <div className="link-tools">
          {fields && <Go label="Edit" run={() => setEditing(true)} />}
          {onAdd && fields && <Go label="Add another" run={onAdd} />}
          {remove}
        </div>
      </>
    ) : undefined,
  );
}
