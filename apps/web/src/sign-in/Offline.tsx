import { useState } from 'react';
import { start } from '../live/session';
import { Go } from '../ui/act';
import { Headed } from './Headed';
import './sign-in.css';

export default function Offline() {
  const [busy, setBusy] = useState(false);
  return (
    <Headed title="Connection lost" note={busy ? 'Reconnecting…' : 'The server does not answer'}>
      <div className="you-row alone">
        <Go
          main
          label="Retry"
          run={() => {
            setBusy(true);
            void start().finally(() => setBusy(false));
          }}
        />
      </div>
    </Headed>
  );
}
