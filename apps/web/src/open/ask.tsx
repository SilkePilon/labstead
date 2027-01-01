import type { FieldInfo } from '@labstead/sdk';
import { labelOf } from '@labstead/sdk';
import { useState } from 'react';
import { Button } from '../components/arc/button/button';
import { ConfirmMorph } from '../components/arc/confirm-morph/confirm-morph';
import { useAction } from '../live/action';
import { run } from '../live/call';
import type { AnyItem, Offer } from '../live/kinds';
import { entryOf, follow } from '../live/topics';
import { ActFace } from '../ui/act';
import { Icon, isIcon } from '../ui/icon';
import { Switch } from '../ui/light';
import { Field, Tabs } from '../ui/tabs';

type Input = Record<string, unknown>;
const numeric = new Set([
  'number',
  'count',
  'percent',
  'bytes',
  'rate',
  'duration',
  'temperature',
  'power',
  'energy',
  'money',
]);
const firstOf = (fields: Record<string, FieldInfo>): Input =>
  Object.fromEntries(
    Object.entries(fields).flatMap(([name, info]) =>
      info.default === undefined ? (info.type === 'flag' ? [[name, false]] : []) : [[name, info.default]],
    ),
  );

function Question({
  name,
  info,
  value,
  onChange,
}: {
  name: string;
  info: FieldInfo;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const label = labelOf(name, info);
  if (info.type === 'flag')
    return (
      <label className="line compact">
        <Switch checked={Boolean(value)} onCheckedChange={onChange} aria-label={label} />
        <b>{label}</b>
      </label>
    );
  if (info.choices)
    return (
      <Tabs
        label={label}
        options={Object.entries(info.choices).map(([id, text]) => ({ value: id, label: text }))}
        value={String(value ?? '')}
        onValueChange={onChange}
      />
    );
  const change = (text: string) =>
    onChange(text === '' ? undefined : numeric.has(info.type) ? Number(text.replace(',', '.')) : text);
  return (
    <Field
      label={info.unit ? `${label} (${info.unit})` : label}
      type={info.type === 'secret' ? 'password' : 'text'}
      value={value === undefined ? '' : String(value)}
      onValueChange={change}
    />
  );
}

export function Ask({ action, item, onDone }: { action: Offer; item: AnyItem; onDone: () => void }) {
  const fields = action.input ?? {};
  const [input, setInput] = useState<Input>(() => firstOf(fields));
  const ready = Object.entries(fields).every(
    ([name, info]) => info.optional || (input[name] !== undefined && !Number.isNaN(input[name])),
  );
  const work = useAction(action.id, item, input);
  return (
    <section className="ask-action">
      <h3 className="sub">{action.name}</h3>
      {action.what && <p className="quiet">{action.what}</p>}
      <div className="ask-fields">
        {Object.entries(fields).map(([name, info]) => (
          <Question
            key={name}
            name={name}
            info={info}
            value={input[name]}
            onChange={(value) => setInput((now) => ({ ...now, [name]: value }))}
          />
        ))}
      </div>
      {work.fault && <p className="bad">{work.fault}</p>}
      <div className="ask-row">
        <ActFace
          work={work}
          label={action.name}
          done={action.done}
          main
          sure={Boolean(action.confirm)}
          disabled={!ready}
        />
        <button type="button" className="act" onClick={onDone}>
          Cancel
        </button>
      </div>
    </section>
  );
}

export function finished(id: string) {
  return new Promise<void>((done, fail) => {
    const stop = follow('tasks', read);
    function read() {
      const task = entryOf('tasks', id);
      if (!task || ['waiting', 'approval', 'busy'].includes(task.state)) return;
      queueMicrotask(stop);
      if (task.state === 'done') done();
      else fail(new Error(task.fault ?? 'Failed'));
    }
    read();
  });
}
const filled = (text: string, item: AnyItem) =>
  text.replace(/\{(\w+)\}/g, (_, field: string) => String(item[field] ?? ''));
const ending = (word: string) => (word.endsWith('…') ? word : `${word}…`);

export function ActionButton({ action, item }: { action: Offer; item: AnyItem }) {
  const icon = isIcon(action.icon) ? <Icon name={action.icon} /> : undefined;
  return (
    <span className="morph">
      <ConfirmMorph
        label={action.name}
        icon={icon}
        prompt={action.confirm ? filled(action.confirm, item) : `${action.name} ${item.name}?`}
        confirmLabel={action.name}
        pendingLabel={ending(action.busy ?? action.name)}
        doneLabel={action.done ?? 'Done'}
        tone={action.strong ? 'danger' : 'neutral'}
        confirmMode={action.strong ? 'hold' : 'press'}
        onConfirm={async () => {
          const task = await run('actions.run', { action: action.id, kind: item.kind, id: item.id, input: {} });
          await finished(task.id);
        }}
      />
    </span>
  );
}
export const InputButton = ({ action, on, onAsk }: { action: Offer; on: boolean; onAsk: () => void }) => (
  <Button size="sm" variant="secondary" aria-pressed={on} onClick={onAsk}>
    {isIcon(action.icon) && <Icon name={action.icon} />} {action.name}
  </Button>
);
