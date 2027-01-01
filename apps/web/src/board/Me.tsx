import { type ComponentProps, type ReactElement, Suspense } from 'react';
import { useMe } from '../live/hooks';
import { useOpened } from '../ui/drop';
import { later } from '../ui/later';

const Menu = later<{ trigger: ReactElement }>(() => import('./MeMenu'));
function Letter(rest: ComponentProps<'button'>) {
  const me = useMe();
  return (
    <button type="button" className="app-card me" aria-label="Account and settings" {...rest}>
      {me?.name.trim().slice(0, 1).toUpperCase()}
    </button>
  );
}
export function Me() {
  const { opened, closed } = useOpened(Menu.load);
  if (!opened) return <Letter {...closed} />;
  return (
    <Suspense fallback={<Letter />}>
      <Menu trigger={<Letter />} />
    </Suspense>
  );
}
