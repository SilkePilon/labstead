import { ActionAct, opener, Tasks } from '../../ui/act';
import type { FaceProps } from '../kit';
import { useOffers } from '../machines/lib';
import { Big, Empty, FootAct, Under } from '../parts';
import { fitOf } from '../short';
import { SourceFace } from '../source';
import { RequestRow, useRequests } from './request-row';

const ROWS = 2;
export default function Requests({ id, size }: FaceProps) {
  const { open, state, sources } = useRequests();
  const first = open[0];
  const approve = useOffers(first).get('approve');
  const at = opener(id);
  const head = { icon: 'people', title: 'Media requests', only: sources.only } as const;
  if (!first) return <SourceFace {...head}>{state !== 'loading' && <Empty>No open requests</Empty>}</SourceFace>;
  if (size === '1x1')
    return (
      <SourceFace {...head}>
        <Big value={open.length} unit="pending" size={fitOf(open.length, 'pending')} />
        <Under>{first.name}</Under>
        {approve && (
          <FootAct>
            <ActionAct key={first.id} action={approve} on={first} />
          </FootAct>
        )}
      </SourceFace>
    );
  return (
    <SourceFace {...head} aside={`${open.length} pending`}>
      <Tasks rows={ROWS}>
        {open.slice(0, ROWS).map((wish) => (
          <RequestRow
            key={wish.id}
            wish={wish}
            source={sources.many ? sources.of(wish) : undefined}
            {...at(wish.id, { name: 'requests' })}
          />
        ))}
      </Tasks>
    </SourceFace>
  );
}
