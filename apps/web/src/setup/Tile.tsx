import type { Platform } from '@labstead/protocol';
import { Searching, Working } from '../dither/busy';
import { Light, useGlow } from '../ui/light';
import { Logo } from '../ui/logo';

const rising = (_: number, v: number) => 0.04 + 0.66 * v ** 3;
export function Tile({
  platform,
  size,
  busy,
  soft: calm,
}: {
  platform?: Platform;
  size: number;
  busy: boolean;
  soft?: boolean;
}) {
  const look = useGlow(rising);
  return (
    <span className="scan-tile" style={{ width: size, height: size, borderRadius: size * 0.27 }}>
      <span className="scan-busy" data-on={busy || undefined}>
        {calm ? <Searching /> : <Working />}
      </span>
      <Light on={!busy && platform?.state === 'found'} look={look} />
      {platform && (
        <span className="scan-logo">
          <Logo name={platform.logo} label={platform.name} size={Math.round(size * 0.54)} />
        </span>
      )}
    </span>
  );
}
