import { useState } from 'react';
import { faultOf, run } from '../live/call';
import { renew, session, signOut } from '../live/session';
import { Act, Go } from '../ui/act';
import { Headed } from './Headed';
import './sign-in.css';
import { useSignLight } from './light';

export default function NewAddress() {
  const boot = session.use((now) => now.boot);
  const [fault, setFault] = useState('');
  useSignLight();
  if (boot?.state !== 'address') return null;
  const { host, me } = boot;
  const may = me.can.access !== 'block';
  const allow = async () => {
    try {
      await run('access.address', { host, allowed: true });
      await renew();
    } catch (error) {
      setFault(faultOf(error));
      throw error;
    }
  };
  const why = may
    ? `${host} is not in the list of allowed addresses`
    : `Someone with the permission “Manage access” has to allow ${host}`;
  return (
    <Headed title="New address" note={fault || why}>
      <div className="you-row alone">
        {may && <Act main id="new-address" label="Allow address" done="Allowed" start={allow} />}
        <Go label="Sign out" run={() => void signOut().catch((error) => setFault(faultOf(error)))} />
      </div>
    </Headed>
  );
}
