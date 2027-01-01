import { useEffect, useRef, useState } from 'react';
import { run } from '../live/call';
import { inside, renew, session } from '../live/session';
import { Line } from '../plugins/Guide';
import { Field } from '../ui/tabs';
import { goTo, trip } from './trip';
import { Ways } from './Ways';

const LONGEST = 40;
const SHOW_MS = 1200;
export function Account() {
  const boot = session.use((now) => now.boot);
  const owner = inside()?.me.name;
  const claim = boot?.state === 'claim' ? boot : null;
  const needs = useRef(claim?.code ?? false);
  const [name, setName] = useState(owner ?? '');
  const [code, setCode] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => trip.get().step === 'account' && void goTo('platform'), SHOW_MS);
    return () => clearTimeout(timer);
  }, [saved]);
  const ticket = async () => {
    const { timeZone, locale } = Intl.DateTimeFormat().resolvedOptions();
    const answer = await run('login.claim', {
      name: name.trim(),
      ...(needs.current && { code: code.trim() }),
      timeZone,
      language: navigator.language || locale,
    });
    return answer.ticket;
  };
  return (
    <Ways
      passkeys={boot?.passkeys ?? false}
      ready={Boolean(name.trim() && (!needs.current || code.trim()))}
      done={Boolean(owner)}
      ticket={ticket}
      onFault={(fault) => trip.set({ fault })}
      onSaved={() => {
        setSaved(true);
        void renew();
      }}
    >
      {(save) => (
        <>
          <Field
            big
            focus={!owner}
            label="Name"
            value={name}
            onValueChange={(next) => !owner && !saved && setName(next.slice(0, LONGEST))}
            onEnter={save}
            complete="username"
          />
          {needs.current && !owner && !saved && (
            <div className="you-code">
              <Field big label="Setup code" value={code} onValueChange={setCode} onEnter={save} />
              {claim?.log && <Line text={claim.log} label="Copy command" />}
            </div>
          )}
        </>
      )}
    </Ways>
  );
}
