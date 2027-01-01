import { useFormat, useMinute } from '../../format';
import { briefTitle } from '../../lib/brief';
import { spanOf } from '../../state/boards';
import { ActionAct, opener, Tasks } from '../../ui/act';
import type { FaceProps } from '../kit';
import { useOffers } from '../machines/lib';
import { Big, Empty, Face, Foot, Pair, Under } from '../parts';
import { CertificateRow, daysLeft, useCertificates } from './certificate-row';

export default function Certificates({ id, size }: FaceProps) {
  const format = useFormat();
  useMinute();
  const { list, soon, isSoon, state } = useCertificates();
  const [w, h] = spanOf(size);
  const at = opener(id);
  const first = list[0];
  const renew = useOffers(first).get('renew');
  const head = { icon: 'certificate', title: 'Certificates' } as const;
  if (!first) return <Face {...head}>{state !== 'loading' && <Empty>No certificates found</Empty>}</Face>;
  const left = daysLeft(first);
  const tone = left < 0 ? 'bad' : isSoon(first) ? 'warn' : undefined;
  const number =
    left < 0 ? (
      <Big value="Expired" size={30} tone="bad" />
    ) : (
      <Big value={left} unit={left === 1 ? 'day' : 'days'} tone={tone} />
    );
  if (w === 1)
    return (
      <Face {...head}>
        {number}
        <Under>{briefTitle(first.name, first.name, undefined)}</Under>
        <Foot left={format.longDate(first.expiresAt)} />
      </Face>
    );
  if (h === 1)
    return (
      <Face {...head}>
        {number}
        <div className="pairs">
          <Pair label={format.longDate(first.expiresAt)} value={<span className="cut host">{first.name}</span>} />
        </div>
        <Foot
          left={
            soon.length > 1
              ? `${soon.length} ${soon.length === 1 ? 'expires' : 'expire'} soon`
              : first.renews
                ? 'Renews automatically'
                : (first.problem ?? format.plural(list.length, 'certificate'))
          }
        />
        {renew && tone && (
          <div className="corner-act">
            <ActionAct action={renew} on={first} />
          </div>
        )}
      </Face>
    );
  return (
    <Face
      {...head}
      aside={
        soon.length
          ? `${soon.length} ${soon.length === 1 ? 'expires' : 'expire'} soon`
          : format.plural(list.length, 'certificate')
      }
    >
      <Tasks rows={5}>
        {list.slice(0, 5).map((one) => (
          <CertificateRow key={one.id} one={one} soon={isSoon(one)} {...at(one.id, { name: 'certificates' })} />
        ))}
      </Tasks>
    </Face>
  );
}
