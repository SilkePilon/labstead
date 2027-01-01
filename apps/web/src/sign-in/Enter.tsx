import type { Ticket } from '@labstead/protocol';
import { useEffect, useState } from 'react';
import { HOUR, useFormat } from '../format';
import { faultOf, run } from '../live/call';
import { inside, renew } from '../live/session';
import { serverNow } from '../live/time';
import { Ways } from '../setup/Ways';
import { Go } from '../ui/act';
import { arrival, leaveArrival } from './arrival';
import { Headed } from './Headed';
import { useSignLight } from './light';
import './sign-in.css';

const SHOW_MS = 900;
const titles: Record<Ticket['reason'], (name: string) => string> = {
  claim: () => 'New account',
  invite: (name) => `Invite for ${name}`,
  return: (name) => `Sign in as ${name}`,
};
export default function Enter() {
  const code = arrival.use(({ now }) => (now.way === 'enter' ? now.code : ''));
  const format = useFormat();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [refused, setRefused] = useState('');
  const [fault, setFault] = useState('');
  const here = inside()?.me.name;
  useSignLight();
  useEffect(() => {
    setTicket(null);
    setRefused('');
    if (!code) return;
    run('login.ticket', { ticket: code }).then(setTicket, (error) => setRefused(faultOf(error)));
  }, [code]);
  const done = () =>
    setTimeout(async () => {
      leaveArrival();
      await renew();
    }, SHOW_MS);
  if (refused)
    return (
      <Headed title="Link not valid" note={refused}>
        <div className="you-row alone">
          <Go main label={here ? 'Open the site' : 'Sign in'} run={leaveArrival} />
        </div>
      </Headed>
    );
  if (!ticket) return <Headed title="Login code" note="Checking…" children={null} />;
  const hours = Math.round((ticket.until - serverNow()) / HOUR);
  const until = hours > 1 ? `Valid for ${hours} hours` : `Valid until ${format.clock(ticket.until)}`;
  return (
    <Headed
      title={titles[ticket.reason](ticket.name)}
      note={fault || (here && here !== ticket.name ? `${here} is signed out on this device` : until)}
    >
      <Ways
        ready
        passkeys={ticket.ways.includes('passkey')}
        ticket={async () => code}
        onFault={setFault}
        onSaved={done}
      />
    </Headed>
  );
}
