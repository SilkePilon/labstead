import type { PluginEntry, PluginState } from '@labstead/protocol';
import type { FieldInfo } from '@labstead/sdk';
import { useEffect, useState } from 'react';
import { faultOf, run } from '../live/call';
import { Switch } from '../ui/light';
import { Field, Tabs } from '../ui/tabs';
import { Rows } from './Rows';
import type { Row } from './row-values';
import { labelOf } from './use-connect';
import { changePlugin } from './use-plugins';
import { asText, readText, type Value } from './values';

const MOST_TABS = 4;

function Written({
  label,
  info,
  value,
  save,
}: {
  label: string;
  info: FieldInfo;
  value: unknown;
  save: (next: Value) => Promise<void>;
}) {
  const saved = asText(value);
  const [text, setText] = useState(saved);
  const [fault, setFault] = useState('');
  useEffect(() => setText(saved), [saved]);
  const settle = async () => {
    if (text === saved) return setFault('');
    try {
      await save(readText(text, info));
      setFault('');
    } catch (error) {
      setFault(faultOf(error));
    }
  };
  return (
    <div className="option-field" onBlur={() => void settle()}>
      <Field
        label={info.example ? `For example ${info.example}` : label}
        value={text}
        onValueChange={setText}
        onEnter={() => void settle()}
        type={info.type === 'secret' ? 'password' : 'text'}
      >
        {info.unit && <span className="option-unit">{info.unit}</span>}
      </Field>
      {fault && (
        <p className="warn-text" role="alert">
          {fault}
        </p>
      )}
    </div>
  );
}

export function Options({
  plugin,
  state,
  onFault,
}: {
  plugin: PluginEntry;
  state: PluginState;
  onFault: (text: string) => void;
}) {
  const fields = Object.entries(plugin.settings).filter(([, { hidden }]) => !hidden);
  if (!fields.length) return null;
  const save = (id: string, value: Value | Row[]) =>
    changePlugin(plugin.id, { settings: { ...state.settings, [id]: value } }, () =>
      run('plugins.settings', { id: plugin.id, settings: { [id]: value } }),
    );
  const quickly = (id: string, value: Value) =>
    void save(id, value).then(
      () => onFault(''),
      (error) => onFault(faultOf(error)),
    );
  return (
    <ul className="options-list">
      {fields.map(([id, info]) => {
        const label = labelOf(id, info);
        const value = state.settings[id] ?? info.default;
        if (info.type === 'rows')
          return <Rows key={id} label={label} info={info} value={value} save={(next) => save(id, next)} />;
        const choices = Object.entries(info.choices ?? {}).map(([key, name]) => ({ value: key, label: name }));
        return (
          <li key={id}>
            <span className="text">
              <b>{label}</b>
              {info.what && <span>{info.what}</span>}
            </span>
            {info.type === 'flag' ? (
              <Switch checked={Boolean(value)} onCheckedChange={(on) => quickly(id, on)} aria-label={label} />
            ) : info.type === 'choice' && choices.length <= MOST_TABS ? (
              <Tabs
                size="sm"
                label={label}
                options={choices}
                value={asText(value)}
                onValueChange={(next) => quickly(id, next)}
              />
            ) : info.type === 'choice' ? (
              <select aria-label={label} value={asText(value)} onChange={(event) => quickly(id, event.target.value)}>
                {choices.map((choice) => (
                  <option key={choice.value} value={choice.value}>
                    {choice.label}
                  </option>
                ))}
              </select>
            ) : (
              <Written label={label} info={info} value={value} save={(next) => save(id, next)} />
            )}
          </li>
        );
      })}
    </ul>
  );
}
