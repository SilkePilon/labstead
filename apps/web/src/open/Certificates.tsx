import { useFormat } from '../format';
import { Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { CertificateRow, useCertificates } from '../widgets/network/certificate-row';
import { useMany } from './many';
import { Frame } from './Sheet';

export default function Certificates() {
  const format = useFormat();
  const { list, soon, isSoon, state } = useCertificates();
  const many = useMany(list, 'certificates', ({ name, hosts }) => `${name} ${hosts.join(' ')}`);
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="certificate" size={18} />}
      title="Certificates"
      note={
        list.length
          ? soon.length
            ? `${soon.length} ${soon.length === 1 ? 'expires' : 'expire'} soon`
            : `First expires on ${format.longDate(list[0]!.expiresAt)}`
          : undefined
      }
      bar={many.bar}
    >
      <Tasks open>
        {many.list.map((one) => (
          <CertificateRow key={one.id} one={one} soon={isSoon(one)} full />
        ))}
      </Tasks>
      {!list.length && state !== 'loading' && <p className="none">No certificates found</p>}
      {many.end}
    </Frame>
  );
}
