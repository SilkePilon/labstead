import { useMemo } from 'react';
import { useItems } from '../../live/hooks';
import type { Device } from '../../ui/device';

export const isPrivate = ({ network }: Device) => network === 'private';

export function useDevices(network?: 'private' | 'home') {
  const { items, state } = useItems('device');
  const list = useMemo(
    () =>
      items
        .filter((device) => !network || isPrivate(device) === (network === 'private'))
        .sort(
          (a, b) =>
            Number(a.state !== 'online') - Number(b.state !== 'online') ||
            a.name.localeCompare(b.name, 'en', { numeric: true }),
        ),
    [items, network],
  );
  return { list, state, online: list.filter((device) => device.state === 'online').length };
}
