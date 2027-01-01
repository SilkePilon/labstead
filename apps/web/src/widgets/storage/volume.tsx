import { useMemo } from 'react';
import { Meter } from '../../dither/charts';
import { useFormat } from '../../format';
import { useItem } from '../../live/hooks';
import { Icon } from '../../ui/icon';
import { Logo } from '../../ui/logo';
import type { FaceProps } from '../kit';
import { AMBER, useById, useOffers } from '../machines/lib';
import { Big, Empty, Face, Foot, Under } from '../parts';
import { useForecasts } from './use-volumes';
import { Expand, logoOf } from './volume-row';

const words = { healthy: 'Healthy', rebuilding: 'Rebuilding', degraded: 'Degraded', failed: 'Failed' } as const;
export default function Volume({ size, source }: FaceProps) {
  const format = useFormat();
  const { item: volume, state } = useItem('volume', source);
  const one = useForecasts(useMemo(() => (volume ? [volume] : []), [volume]))[0];
  const apps = useById('app');
  const may = useOffers(volume).has('expand');
  const small = size === '1x1';
  if (!volume)
    return (
      <Face icon="database" title="Volume">
        {state !== 'loading' && <Empty>{source ? 'Volume not found' : 'No volume selected'}</Empty>}
      </Face>
    );
  const logo = logoOf(volume, apps);
  const head = {
    icon: logo ? <Logo name={logo} label={volume.name} size={17} /> : <Icon name="database" size={14} weight={1.9} />,
    title: volume.name,
    className: 'app-face',
  };
  if (!one)
    return (
      <Face {...head}>
        {volume.used === undefined ? (
          <Big
            value={words[volume.state]}
            size={small ? 24 : 32}
            tone={volume.state === 'failed' ? 'bad' : undefined}
          />
        ) : (
          <Big value={format.parts.bytes(volume.used)[0]} unit={format.parts.bytes(volume.used)[1]} />
        )}
        <Under>{volume.used === undefined ? 'Size not known' : 'used, no limit'}</Under>
      </Face>
    );
  const acts = !small && may && one.to !== undefined && one.fullIn !== undefined;
  return (
    <Face {...head}>
      <Big value={Math.round(one.share)} unit={small ? '%' : '% used'} />
      {acts && (
        <div className="corner-act">
          <Expand one={one} />
        </div>
      )}
      <Meter value={one.used / one.size} tone={one.soon ? AMBER : undefined} className="bar" />
      <Foot
        left={
          <span className={one.soon ? 'warn-text' : ''}>
            {one.perDay === undefined ? `${format.bytes(one.size - one.used)} free` : one.note}
          </span>
        }
        right={small ? undefined : `${format.bytes(one.used)} of ${format.bytes(one.size)}`}
      />
    </Face>
  );
}
