import type { Variable } from '@labstead/sdk';
import { useState } from 'react';
import { faultOf, run } from '../live/call';
import { useItem, useMay } from '../live/hooks';
import type { ItemOf } from '../live/kinds';
import { Frame } from '../open/Sheet';
import type { View } from '../state/ui';
import { copyText } from '../ui/copy';
import { Fold } from '../ui/fold';
import { Icon } from '../ui/icon';
import { ItemMark } from '../ui/mark';
import { Field } from '../ui/tabs';
import { hasPending, Pending } from './settings/Pending';
import { put, useSetup } from './settings/state';

const tidy = (name: string) => name.replace(/[^A-Za-z0-9_.-]+/g, '_').replace(/^[^A-Za-z_]+/, '');
const isHidden = ({ secret }: Variable) => secret !== undefined;

function Secret({ app, variable, onReplace }: { app: string; variable: Variable; onReplace: () => void }) {
  const may = useMay('secrets');
  const [value, setValue] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const show = async () => {
    if (value !== null) return setValue(null);
    try {
      setValue((await run('apps.reveal', { id: app, name: variable.name })).value);
      setNote('');
    } catch (error) {
      setNote(faultOf(error));
    }
  };
  return (
    <span className="var-secret">
      <Icon name="lock" size={15} />
      <span className="cut" title={note || undefined}>
        {note || (value ?? variable.secret)}
      </span>
      {may && (
        <button type="button" className="var-show" onClick={() => void show()}>
          {value === null ? 'Show' : 'Hide'}
        </button>
      )}
      {value !== null && (
        <button type="button" className="var-show" onClick={() => void copyText(value)}>
          Copy
        </button>
      )}
      <button type="button" className="var-show" onClick={onReplace}>
        Replace
      </button>
    </span>
  );
}

function Row({
  app,
  variable,
  old,
  off,
  onChange,
  onRemove,
}: {
  app: string;
  variable: Variable;
  old?: Variable;
  off: boolean;
  onChange: (next: Variable) => void;
  onRemove: () => void;
}) {
  return (
    <li data-changed={(old?.value !== variable.value && !isHidden(variable)) || undefined}>
      <code className="cut" title={variable.name}>
        {variable.name}
      </code>
      {isHidden(variable) ? (
        <Secret app={app} variable={variable} onReplace={() => onChange({ name: variable.name, value: '' })} />
      ) : (
        <Field
          label={variable.name}
          value={variable.value ?? ''}
          onValueChange={(value) => onChange({ name: variable.name, value })}
        />
      )}
      {!off && (
        <button
          type="button"
          aria-label={
            old && variable.value !== old.value && isHidden(old) ? `Keep ${variable.name}` : `Remove ${variable.name}`
          }
          onClick={() => (old && isHidden(old) && !isHidden(variable) ? onChange(old) : onRemove())}
        >
          <Icon name={old && isHidden(old) && !isHidden(variable) ? 'undo' : 'trash'} size={15} />
        </button>
      )}
    </li>
  );
}

export default function VariablesView({ id = '' }: View) {
  const { item: app } = useItem('app', id);
  if (!app)
    return (
      <Frame lead={<Icon name="code" size={18} />} title="Variables">
        <p className="none">App not found</p>
      </Frame>
    );
  return <Found app={app} />;
}
function Found({ app }: { app: ItemOf<'app'> }) {
  const setup = useSetup(app.id);
  const may = useMay('change');
  const { base, now, stage, view } = setup;
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const list = now.variables ?? [];
  const taken = list.some((variable) => variable.name === name);
  const why = view?.locks.variables;
  const off = Boolean(why) || !may || (stage !== 'idle' && stage !== 'failed');
  const save = (variables: Variable[]) => put(app.id, base, { variables });
  const add = () => {
    if (!name || taken) return;
    save([...list, { name, value }]);
    setName('');
    setValue('');
  };
  return (
    <Frame
      lead={<ItemMark item={app} size={42} />}
      title="Variables"
      note={why ?? app.name}
      fold={
        <Fold open={hasPending(setup)}>
          <Pending app={app} setup={setup} />
        </Fold>
      }
    >
      <div className="vars" inert={off}>
        <ul>
          {list.map((variable) => (
            <Row
              key={variable.name}
              app={app.id}
              variable={variable}
              old={base.variables?.find((one) => one.name === variable.name)}
              off={off}
              onChange={(next) => save(list.map((one) => (one.name === variable.name ? next : one)))}
              onRemove={() => save(list.filter((one) => one.name !== variable.name))}
            />
          ))}
        </ul>
        {!list.length && <p className="none">{setup.state === 'loading' ? 'Loading variables…' : 'No variables'}</p>}
        {!off && (
          <div className="var-add">
            <Field label="Name" value={name} onValueChange={(text) => setName(tidy(text))} onEnter={add} />
            <Field label="Value" value={value} onValueChange={setValue} onEnter={add} />
            <button type="button" className="act" disabled={!name || taken} onClick={add}>
              {taken ? 'Name in use' : 'Add'}
            </button>
          </div>
        )}
      </div>
    </Frame>
  );
}
