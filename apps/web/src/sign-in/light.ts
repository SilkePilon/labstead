import { useEffect } from 'react';
import { ui } from '../state/ui';

const light = { peak: 0.5, y: 0.5, wide: 0.32, tall: 0.42 };
export const useSignLight = () =>
  useEffect(() => {
    ui.set({ light: innerWidth <= 760 ? { ...light, y: 0.2 } : light });
    return () => ui.set({ light: null });
  }, []);
