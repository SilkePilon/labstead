import { useState } from 'react';
import { Icon } from '../ui/icon';
import { Field } from '../ui/tabs';

export function Mail({
  value,
  provider,
  onPick,
}: {
  value: string;
  provider: string | null;
  onPick: (mail: string) => void;
}) {
  const [text, setText] = useState(value);
  const next = text.trim();
  const ready = next !== value && (!next || /^\S+@\S+\.\S+$/.test(next));
  return (
    <section className="acc-group acc-keys" aria-label="Mail address">
      <h4>
        <Icon name="mail" size={15} /> Mail address
        <span className="own-hint cut">{provider ? `Recognizes this account at ${provider}` : ''}</span>
        {ready && (
          <button type="button" className="up-source" onClick={() => onPick(next)}>
            Save
          </button>
        )}
      </h4>
      <div className="own-form">
        <Field label="Mail address" value={text} onValueChange={setText} onEnter={() => ready && onPick(next)} />
      </div>
    </section>
  );
}
