import { Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { Logo } from '../ui/logo';
import { RequestRow, useRequests } from '../widgets/media/request-row';
import { useMany } from './many';
import { Frame } from './Sheet';

const PAST = 20;
export default function Requests() {
  const { open, past, state, sources } = useRequests();
  const many = useMany(open, 'requests', ({ name, user = '' }) => `${name} ${user}`);
  const { only } = sources;
  const rowOf = (wish: (typeof open)[number]) => (
    <RequestRow key={wish.id} wish={wish} source={sources.many ? sources.of(wish) : undefined} full />
  );
  return (
    <Frame
      loading={state === 'loading'}
      lead={only?.logo ? <Logo name={only.logo} label={only.name} size={22} /> : <Icon name="people" size={18} />}
      title="Media requests"
      note={open.length ? `${open.length} pending` : 'None pending'}
      bar={many.bar}
    >
      <Tasks open>{many.list.map(rowOf)}</Tasks>
      {!open.length && state !== 'loading' && <p className="none">No open requests</p>}
      {many.end}
      {past.length > 0 && !many.words && (
        <>
          <h3 className="sub">Earlier</h3>
          <Tasks open>{past.slice(0, PAST).map(rowOf)}</Tasks>
        </>
      )}
    </Frame>
  );
}
