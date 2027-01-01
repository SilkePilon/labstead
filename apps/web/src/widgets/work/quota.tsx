import { Meter } from '../../dither/charts';
import { useFormat, useMinute } from '../../format';
import { Logo } from '../../ui/logo';
import type { FaceProps } from '../kit';
import { AMBER } from '../machines/lib';
import { Big, Empty, Face, Foot } from '../parts';
import { periodText, resetText, useQuotas } from './quotas';

export default function QuotaCard({ source, size }: FaceProps) {
  const format = useFormat();
  useMinute();
  const { list, limit, state, sources } = useQuotas();
  const quota = source === undefined ? list[0] : list.find(({ id }) => id === source);
  if (!quota)
    return (
      <Face icon="hourglass" title="Usage limit">
        {state !== 'loading' && <Empty>{source ? 'Not found' : 'No usage limits'}</Empty>}
      </Face>
    );
  const small = size === '1x1';
  const near = quota.used >= limit;
  const logo = quota.logo ?? sources.of(quota)?.logo;
  return (
    <Face
      icon={logo ? <Logo name={logo} label={quota.name} size={17} /> : 'hourglass'}
      title={quota.name}
      aside={small ? undefined : periodText(quota)}
      className={logo ? 'app-face' : undefined}
    >
      <Big value={Math.round(quota.used)} unit={small ? '%' : '% used'} />
      <Meter value={quota.used / 100} tone={near ? AMBER : undefined} className="bar" />
      <Foot
        left={resetText(quota, format) ?? quota.plan}
        right={small || quota.resetsAt === undefined ? undefined : quota.plan}
      />
    </Face>
  );
}
