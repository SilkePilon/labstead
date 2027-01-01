import { useState } from 'react';
import { useFormat } from '../format';
import { faultOf, run } from '../live/call';
import { useCall } from '../live/hooks';
import { Icon } from '../ui/icon';
import { Sure } from '../ui/sure';
import { Field } from '../ui/tabs';

export function Addresses() {
  const format = useFormat();
  const { data, state, again } = useCall('access.addresses', {}, { fresh: 0 });
  const [host, setHost] = useState('');
  const [fault, setFault] = useState('');
  const send = async (one: string, allowed: boolean) => {
    setFault('');
    try {
      await run('access.address', { host: one, allowed });
      if (allowed) setHost('');
      await again();
    } catch (error) {
      setFault(faultOf(error));
    }
  };
  const clean = host
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/$/, '');
  return (
    <section className="watch-now login-hosts">
      <h4>Allowed addresses</h4>
      <ul>
        {data?.map(({ host: one, added }) => (
          <li key={one}>
            <Icon name="globe" size={16} />
            <span className="text">
              <b className="cut">{one}</b>
              <span className="cut">
                {added === null ? 'Set in LABSTEAD_URL' : `Added on ${format.longDate(added)}`}
              </span>
            </span>
            {one === location.host ? (
              <span className="quiet">In use</span>
            ) : (
              added !== null && <Sure label="Remove" sure="Confirm removal" run={() => void send(one, false)} />
            )}
          </li>
        ))}
      </ul>
      {state === 'ready' && !data?.length && <p>No addresses added</p>}
      <div className="login-add">
        <Field
          label="Add address"
          value={host}
          onValueChange={setHost}
          onEnter={() => clean && void send(clean, true)}
        />
        <button type="button" className="act" disabled={!clean} onClick={() => void send(clean, true)}>
          Add
        </button>
      </div>
      {fault && (
        <p className="bad" role="alert">
          {fault}
        </p>
      )}
    </section>
  );
}
