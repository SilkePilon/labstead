import type { Connection, PluginEntry } from '@labstead/protocol';
import { useMemo, useState } from 'react';
import { KeyFields, MoreFields } from '../plugins/Fields';
import { GuideBody } from '../plugins/Guide';
import { useConnect } from '../plugins/use-connect';
import { GREEN, LitIcon } from '../ui/lit';

export function AddPlugin({ plugin, plain }: { plugin: PluginEntry; plain?: boolean }) {
  const target = useMemo(() => ({ key: plugin.id, name: plugin.name, plugin }), [plugin]);
  const [made, setMade] = useState<Connection | null>(null);
  const by = useConnect(target, setMade);
  const guide = plugin.connect?.guide;
  const wrong = by.fault || Object.values(by.faults)[0];
  return (
    <div className="guide in-place">
      <KeyFields by={by} name={plugin.name} />
      {wrong && (
        <p className="key-fault" role="alert">
          {wrong}
        </p>
      )}
      {made && !wrong && (
        <p className="made-link" role="status">
          <LitIcon icon="check" on tone={GREEN} /> {made.name} connected
        </p>
      )}
      <div className="key-tools">
        <MoreFields by={by} name={plugin.name} />
      </div>
      {guide && !plain && <GuideBody guide={guide} target={target} address={by.place} />}
    </div>
  );
}
