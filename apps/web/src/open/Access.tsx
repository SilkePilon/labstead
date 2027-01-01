import type { Account as Entry } from '@labstead/protocol';
import { useEffect, useRef, useState } from 'react';
import { change, dropLogins, linkOf, load, useAccounts } from '../access/accounts';
import { Connect } from '../access/Connect';
import { Invite } from '../access/Invite';
import { List } from '../access/List';
import { OwnPane } from '../access/OwnPane';
import { Pane } from '../access/Pane';
import { useThin } from '../access/use-thin';
import { isActive } from '../access/words';
import { useCall, useMay, useMe, useSettings } from '../live/hooks';
import { Locked } from '../settings/Locked';
import { keepPlace, type View } from '../state/ui';
import { Icon } from '../ui/icon';
import { Frame } from './Sheet';
import '../access/own.css';

export default function Access({ id: first }: View) {
  const me = useMe()!;
  const may = useMay('access');
  const narrow = useThin();
  const { on } = useSettings().assistant;
  const { list, fault } = useAccounts(may);
  const provider = useCall('access.provider', me.level === 'owner' ? {} : null).data;
  const [who, setWho] = useState<string | null>(first ?? null);
  const [fresh, setFresh] = useState<string | null>(null);
  const helpers = useRef<Entry[]>([]);
  useEffect(() => keepPlace({ id: who ?? undefined }), [who]);
  useEffect(() => dropLogins, []);
  useEffect(() => {
    if (may) void load();
  }, [on, may]);
  const lead = <Icon name="people" size={18} />;
  if (!may)
    return (
      <Frame lead={lead} title="Users and access">
        <Locked>Users and access need the permission “Manage access”.</Locked>
      </Frame>
    );
  const isNew = (id: string | null) => id === 'invite' || (id === 'connect' && on);
  const now = list?.filter(({ kind }) => kind === 'assistant') ?? [];
  if (now.length) helpers.current = now;
  const all = [...(list ?? []).filter(({ kind }) => kind !== 'assistant'), ...helpers.current];
  const isOff = (account: Entry) => account.paused || (account.kind !== 'user' && !on);
  const start = all.find(({ id }) => id === 'chat')?.id ?? me.id;
  const shown =
    all.find(({ id }) => id === who) ?? (narrow || isNew(who) ? undefined : all.find(({ id }) => id === start));
  const back = () => setWho(null);
  const connected = (id: string) => {
    setFresh(id);
    setWho(id);
  };
  const mails = provider?.on ? provider.name : null;
  const pane =
    who === 'invite' ? (
      <Invite key="invite" provider={mails} onDone={setWho} />
    ) : who === 'connect' && on ? (
      <Connect key="connect" onDone={connected} />
    ) : shown?.id === me.id ? (
      <OwnPane key={me.id} me={me} account={shown} onName={(name) => void change(shown, { name })} />
    ) : (
      shown && (
        <Pane
          key={shown.id}
          account={shown}
          off={isOff(shown)}
          fresh={shown.id === fresh}
          link={linkOf(shown)}
          mails={mails}
          onGone={back}
        />
      )
    );
  const deep = narrow && pane;
  const active = all.filter((account) => !isOff(account) && isActive(account)).length;
  return (
    <Frame
      className="up"
      lead={lead}
      title="Users and access"
      loading={!list && !fault}
      note={fault ? <span className="bad">{fault}</span> : list ? `${active} active now` : undefined}
    >
      {!deep && (
        <List
          all={all}
          who={isNew(who) ? who : (shown?.id ?? null)}
          isOff={isOff}
          fresh={fresh}
          helps={on}
          onPick={setWho}
        />
      )}
      {deep && (
        <button type="button" className="up-back" onClick={back}>
          <Icon name="back" size={16} weight={2} /> Back
        </button>
      )}
      {list && pane}
    </Frame>
  );
}
