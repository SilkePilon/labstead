import { useCallback, useRef, useState } from 'react';
import { faultOf } from '../live/call';

export function useAsk() {
  const [now, set] = useState<{ busy?: string; fault?: string }>({});
  const busy = useRef(false);
  const ask = useCallback(async (key: string, start: () => Promise<unknown>) => {
    if (busy.current) return false;
    busy.current = true;
    set({ busy: key });
    try {
      await start();
      set({});
      return true;
    } catch (error) {
      set({ fault: faultOf(error) });
      return false;
    } finally {
      busy.current = false;
    }
  }, []);
  return { ...now, ask };
}
