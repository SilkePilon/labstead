import { useCall } from '../live/hooks';
import { trip } from './trip';

export const usePages = () => useCall('setup.pages', trip.use(({ step }) => step) === 'pages' ? {} : null);
export function usePagesChoice(): string[] | null {
  const { data } = usePages();
  const off = trip.use((now) => now.off);
  return data ? data.map(({ id }) => id).filter((id) => !off.includes(id)) : null;
}
