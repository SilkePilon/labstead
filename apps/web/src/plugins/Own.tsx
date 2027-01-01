import { useState } from 'react';
import { Button } from '../components/arc/button/button';
import { CopyButton } from '../components/arc/copy-button/copy-button';
import { CallFault, faultOf, run } from '../live/call';
import { renew } from '../live/session';
import { pushView } from '../state/ui';
import { Go } from '../ui/act';
import { Icon, type IconName } from '../ui/icon';
import { Field } from '../ui/tabs';

const example = `id: pool-heater
name: Pool heater
what: Water temperature
about: Shows the temperature of the water.
group: Home
icon: temp

connect:
  fields:
    address: { type: address }
  test:
    get: /status

collect:
  status:
    every: 30s
    get: /status
    items:
      sensor:
        id: pool
        name: Pool
        type: temperature
        value: .temperature`;
const guide: [icon: IconName, title: string, note: string][] = [
  ['file', 'One file', 'Name, address and widgets in YAML'],
  ['code', 'Optional TypeScript', 'Runs in a sandbox'],
  ['shield', 'Actions start blocked', 'Allowed per action under Permissions'],
  ['share', 'Publish', 'Reviewed in a pull request'],
];
const reveal = (node: HTMLElement | null) => node?.scrollIntoView({ block: 'nearest' });
const LARGEST = 5_000_000;
export function Own() {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [fault, setFault] = useState('');
  const [again, setAgain] = useState<(() => void) | null>(null);
  const take = async (send: (replace: boolean) => Promise<{ id: string }>, replace = false) => {
    if (busy) return;
    setBusy(true);
    setFault('');
    setAgain(null);
    try {
      const { id } = await send(replace);
      await renew();
      setValue('');
      pushView({ name: 'plugin', id, tab: 'may' });
    } catch (error) {
      setFault(faultOf(error));
      if (error instanceof CallFault && error.code === 'exists') setAgain(() => () => void take(send, true));
    }
    setBusy(false);
  };
  const add = () => {
    const source = value.trim();
    if (source) void take((replace) => run('plugins.add', { source, replace }));
  };
  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > LARGEST) return setFault(`${file.name} is larger than 5 MB`);
    const text = await file.text();
    void take((replace) => run('plugins.upload', { name: file.name, text, replace }));
  };
  return (
    <div className="own">
      <ol className="own-steps">
        {guide.map(([icon, title, note]) => (
          <li key={title}>
            <span className="app-card" style={{ width: 38 }}>
              <Icon name={icon} size={18} />
            </span>
            <span className="text">
              <b>{title}</b>
              <span>{note}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="own-file">
        <pre>{example}</pre>
        <CopyButton value={example} label="Copy" />
      </div>
      <div className="own-add">
        <Field
          label="Folder on the server, file address or git URL"
          value={value}
          onValueChange={(next) => {
            setValue(next);
            setFault('');
            setAgain(null);
          }}
          onEnter={add}
        >
          <label className="act own-file-pick">
            Select file
            <input
              type="file"
              accept=".yaml,.yml,.json"
              disabled={busy}
              onChange={(event) => {
                void upload(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
          </label>
          <Button size="sm" loading={busy} disabled={!value.trim()} onClick={add}>
            Add
          </Button>
        </Field>
        {fault ? (
          <pre ref={reveal} className="own-fault" role="alert">
            {fault}
          </pre>
        ) : null}
        {again && <Go label="Replace plugin" run={again} />}
        {!fault && <p>Not reviewed, read access only</p>}
      </div>
    </div>
  );
}
