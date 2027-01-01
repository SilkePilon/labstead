import { type ClipboardEvent, type ReactNode, useState } from 'react';
import { Working } from '../dither/busy';
import { Icon } from '../ui/icon';
import { Field, Tabs } from '../ui/tabs';
import { type Connect, type Entry, labelOf } from './use-connect';
import { plural } from './words';

const MOST_TABS = 4;
interface Shown {
  entry: Entry;
  by: Connect;
  first?: boolean;
  tight?: boolean;
  children?: ReactNode;
}
function Value({ entry, by, first, tight, children }: Shown) {
  const { id, info, kept } = entry;
  const label = labelOf(id, info);
  const value = by.readField(entry);
  const write = (next: string) => by.write(id, next);
  const example = info.example && info.type !== 'secret' && !tight ? `, for example ${info.example}` : '';
  const shown = `${label}${kept ? ' (saved)' : first && by.free && info.optional ? ' (optional)' : example}`;
  if (info.type === 'choice' && info.choices) {
    const options = Object.entries(info.choices).map(([key, name]) => ({ value: key, label: name }));
    return (
      <div className="pick-field">
        <span>{label}</span>
        {options.length > MOST_TABS ? (
          <select aria-label={label} value={value} onChange={(event) => write(event.target.value)}>
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        ) : (
          <Tabs size="sm" label={label} options={options} value={value} onValueChange={write} />
        )}
      </div>
    );
  }
  const lines = value.includes('\n') ? value.trim().split('\n').length : 0;
  if (lines)
    return (
      <div className="field pasted">
        <Icon name="file" size={16} />
        <span className="cut">
          {label}, {plural(lines, 'line')}
        </span>
        <button type="button" className="field-clear" aria-label={`Clear ${label}`} onClick={() => write('')}>
          <Icon name="close" size={14} weight={2} />
        </button>
        {children}
      </div>
    );
  const paste = (event: ClipboardEvent) => {
    const text = event.clipboardData.getData('text');
    if (info.type !== 'secret' || !text.trim().includes('\n')) return;
    event.preventDefault();
    write(text);
  };
  return (
    <div className="field-row" onPasteCapture={paste}>
      <Field
        type={info.type === 'secret' ? 'password' : 'text'}
        label={shown}
        value={value}
        onValueChange={write}
        onEnter={by.link}
      >
        {children}
      </Field>
    </div>
  );
}

export function FieldGo({ by, label }: { by: Connect; label: string }) {
  const busy = by.step === 'testing';
  return (
    <button
      type="button"
      className={`field-go${by.ready ? ' ready' : ''}`}
      aria-label={label}
      aria-busy={busy}
      disabled={!by.ready && !busy}
      onClick={by.link}
    >
      {busy && <Working />}
      <Icon name="forward" size={16} weight={2} />
    </button>
  );
}

export function KeyFields({ by, name }: { by: Connect; name: string }) {
  const { main } = by;
  return (
    <div className="key-fields" data-many={main.length > 2 || undefined}>
      {main.map((entry, i) => (
        <Value key={entry.id} entry={entry} by={by} first tight={main.length === 2}>
          {i === main.length - 1 && <FieldGo by={by} label={`Connect ${name}`} />}
        </Value>
      ))}
    </div>
  );
}

export function MoreFields({ by, name }: { by: Connect; name: string }) {
  const [open, setOpen] = useState(false);
  const wrong = by.more.some(({ id }) => by.faults[id]);
  if (!by.more.length) return null;
  const shown = open || wrong;
  return (
    <>
      {shown && (
        <div className="more-fields">
          {by.more.map((entry, i) => (
            <div key={entry.id} className="more-field">
              <Value entry={entry} by={by}>
                {i === by.more.length - 1 && <FieldGo by={by} label={`Connect ${name}`} />}
              </Value>
              {by.faults[entry.id] && <p className="warn-text">{by.faults[entry.id]}</p>}
              {entry.info.what && <p>{entry.info.what}</p>}
            </div>
          ))}
        </div>
      )}
      <button type="button" className="key-help more" aria-expanded={shown} onClick={() => setOpen(!shown)}>
        <Icon name="sliders" size={15} weight={1.8} />
        {shown ? 'Fewer fields' : 'More fields'}
      </button>
    </>
  );
}
