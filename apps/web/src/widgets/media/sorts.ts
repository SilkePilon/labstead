import type { ItemOf } from '../../live/kinds';
import type { IconName } from '../../ui/icon';

type Sort = NonNullable<ItemOf<'stream'>['type']>;
const icons: Record<Sort, IconName> = {
  movie: 'film',
  series: 'tv',
  music: 'music',
  book: 'note',
  audiobook: 'headphones',
  live: 'dish',
  other: 'file',
};
export const sortIcon = (sort: Sort | undefined, other: IconName): IconName => (sort && icons[sort]) ?? other;
type Screen = NonNullable<ItemOf<'stream'>['screen']>;
const screens: Record<Screen, IconName> = {
  tv: 'tv',
  phone: 'phone',
  tablet: 'tablet',
  laptop: 'laptop',
  web: 'globe',
  speaker: 'music',
  other: 'play',
};
export const screenIcon = (screen: Screen | undefined): IconName => (screen && screens[screen]) ?? 'play';
