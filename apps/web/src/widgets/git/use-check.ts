import { useState } from 'react';
import { still } from '../../dither/engine';
import { faultOf, run } from '../../live/call';
import { offerOf, type Synced } from './use-sync';

const AT_ONCE = 4;
const LEAST = 1500;
export function useCheck(list: readonly Synced[]) {
  const [since, setSince] = useState<number | null>(null);
  const [fault, setFault] = useState<string>();
  const wanted = list.some((one) => one.state === 'outOfSync') ? 'sync' : 'refresh';
  const able = list.flatMap((one) => {
    const action = (wanted === 'refresh' || one.state === 'outOfSync') && offerOf(one, wanted);
    return action ? [{ one, action }] : [];
  });
  const check = async () => {
    if (since !== null || !able.length) return;
    setFault(undefined);
    setSince(performance.now());
    const queue = [...able];
    const least = new Promise((done) => setTimeout(done, still() ? 0 : LEAST));
    const walk = async () => {
      for (let next = queue.shift(); next; next = queue.shift())
        await run('actions.run', { action: next.action.id, kind: 'gitops', id: next.one.id, input: {} });
    };
    const results = await Promise.allSettled([...Array.from({ length: AT_ONCE }, walk), least]);
    const bad = results.find((result) => result.status === 'rejected');
    if (bad) setFault(faultOf(bad.reason));
    setSince(null);
  };
  const label = wanted === 'sync' ? 'Sync' : 'Check';
  return { check, since, fault, label: fault ? 'Retry' : label, failed: `${label} failed`, able: able.length > 0 };
}
