import { useSyncExternalStore } from 'react';

const thin = matchMedia('(max-width: 760px)');
const listen = (run: () => void) => {
  thin.addEventListener('change', run);
  return () => thin.removeEventListener('change', run);
};
export const useThin = () => useSyncExternalStore(listen, () => thin.matches);
