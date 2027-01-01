import { useMemo } from 'react';
import { useItems } from '../../live/hooks';
import type { App } from './lib';

export interface Eater {
  app: App;
  memory: number;
  cpu: number;
  line: number;
}
const CLOSE = 0.9;
const ABOVE = 1.05;
export function useTop(by: 'memory' | 'cpu') {
  const { items: apps, state } = useItems('app');
  const { items: parts } = useItems('part');
  return useMemo(() => {
    const reserved = new Map<string, number>();
    for (const { app, memoryReserved } of parts)
      if (app && memoryReserved) reserved.set(app, (reserved.get(app) ?? 0) + memoryReserved);
    const askedOf = (app: App) => app.memoryReserved ?? reserved.get(app.id) ?? 0;
    const active = apps.filter((app) => app.state === 'running' && (app.memory ?? app.cpu) !== undefined);
    const limited = active.filter((app) => app.memoryLimit).length;
    const asked = active.filter(askedOf).length;
    const line: 'limit' | 'requested' | undefined =
      !limited && !asked ? undefined : asked > limited ? 'requested' : 'limit';
    const list = active
      .map(
        (app): Eater => ({
          app,
          memory: app.memory ?? 0,
          cpu: app.cpu ?? 0,
          line: line === 'requested' ? askedOf(app) : line === 'limit' ? (app.memoryLimit ?? 0) : 0,
        }),
      )
      .filter((one) => one[by] > 0)
      .sort((a, b) => b[by] - a[by]);
    const over = ({ memory, line: at }: Eater) => at > 0 && memory > at * (line === 'requested' ? ABOVE : CLOSE);
    return { list, line, over, state };
  }, [apps, parts, by, state]);
}
export const peakOf = (list: readonly Eater[], by: 'memory' | 'cpu') =>
  by === 'cpu'
    ? Math.max(0.01, ...list.map(({ cpu }) => cpu))
    : Math.max(1, ...list.map(({ memory, line }) => Math.max(memory, Math.min(line, memory * 3))));
