import { useEffect } from 'react';
import { run } from '../live/call';

export function useSeek(plugins: readonly string[], network = true) {
  const list = [...new Set(plugins)].sort().join();
  useEffect(() => {
    if (list) run('discovery.seek', { plugins: list.split(','), network }).catch(() => {});
  }, [list, network]);
}
