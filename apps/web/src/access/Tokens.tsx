import { useState } from 'react';
import { useFormat } from '../format';
import { faultOf, run } from '../live/call';
import { useCall } from '../live/hooks';
import { Copy } from '../ui/copy';
import { Icon } from '../ui/icon';
import { Sure } from '../ui/sure';
import { Field } from '../ui/tabs';
import { onDay } from './words';

export function Tokens() {
  const format = useFormat();
  const { data, again } = useCall('access.tokens', {}, { fresh: 0 });
  const [name, setName] = useState<string | null>(null);
  const [made, setMade] = useState<{ id: string; token: string } | null>(null);
  const [fault, setFault] = useState('');
  const attempt = async (work: () => Promise<unknown>) => {
    setFault('');
    try {
      await work();
    } catch (error) {
      setFault(faultOf(error));
    }
    await again();
  };
  const add = () =>
    name?.trim() &&
    attempt(async () => {
      const { token, entry } = await run('access.addToken', { name: name.trim() });
      setMade({ id: entry.id, token });
      setName(null);
    });
  return (
    <section className="acc-group acc-keys" aria-label="Access tokens">
      <h4>
        <Icon name="code" size={15} /> Access tokens
        <span className="own-hint cut">Read only</span>
        {name === null && (
          <button type="button" className="up-source" onClick={() => setName('')}>
            Add token
          </button>
        )}
      </h4>
      {data && data.length > 0 && (
        <ul>
          {data.map(({ id, name: title, added, used }) => (
            <li key={id}>
              <span className="lit-icon">
                <Icon name="code" size={15} />
              </span>
              <span className="acc-key">
                <b className="cut">{title}</b>
                <span className="cut">{used ? `Used ${format.past(used)}` : `Added ${onDay(added, format)}`}</span>
              </span>
              <Sure
                label="Remove"
                sure="Confirm removal"
                run={() => void attempt(() => run('access.removeToken', { id }))}
              />
            </li>
          ))}
        </ul>
      )}
      {made && data?.some(({ id }) => id === made.id) && (
        <div className="own-made">
          <code>{made.token}</code>
          <div className="own-acts">
            <span>Shown once</span>
            <Copy main label="Copy token" text={made.token} />
          </div>
        </div>
      )}
      {name !== null && (
        <div className="own-form">
          <Field focus label="Name, such as Prometheus" value={name} onValueChange={setName} onEnter={add} />
          <div className="own-acts">
            <span />
            <button type="button" className="act" onClick={() => setName(null)}>
              Cancel
            </button>
            <button type="button" className="act main" disabled={!name.trim()} onClick={add}>
              Create token
            </button>
          </div>
        </div>
      )}
      {fault && (
        <p className="own-note bad" role="alert">
          {fault}
        </p>
      )}
    </section>
  );
}
