import type { Item } from '@labstead/sdk';

export const appOf = (item: Item | undefined) => (item?.kind === 'app' ? item.id : item?.app);
