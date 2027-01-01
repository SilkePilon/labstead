import type { Item } from '@labstead/sdk';
import type { ItemOf } from '../../live/kinds';
import { pluginOf } from '../../live/kinds';
import { Chip } from '../../ui/act';
import { Icon, type IconName } from '../../ui/icon';
import { AppMark, Logo } from '../../ui/logo';
import { type Change, iconOf } from './use-changes';

export const sourceOf = (item: Pick<Item, 'from'> | undefined) => pluginOf(item?.from[0]?.plugin ?? '');
export function ChangeMark({
  change,
  app,
  from,
  size,
}: {
  change: Change;
  app: ItemOf<'app'> | undefined;
  from?: string;
  size?: number;
}) {
  return app ? (
    <AppMark name={app.logo} label={app.name} from={from} size={size} />
  ) : (
    <Chip icon={iconOf(change)} from={from} size={size} />
  );
}
export const SourceLogo = ({
  item,
  icon,
  size = 18,
}: {
  item: Pick<Item, 'from'> | undefined;
  icon: IconName;
  size?: number;
}) => {
  const plugin = sourceOf(item);
  return plugin?.logo ? <Logo name={plugin.logo} label={plugin.name} size={size} /> : <Icon name={icon} size={size} />;
};
