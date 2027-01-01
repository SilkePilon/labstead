import type { Known } from '@labstead/protocol/marks';
import type { Base } from '@labstead/sdk';
import type { Trouble } from '../dither/trouble';
import { kindOf } from '../live/kinds';
import { Chip } from './act';
import { type Device, DeviceMark } from './device';
import { isIcon } from './icon';
import { AppMark, MachineMark } from './logo';

export type Marked = Base & Omit<Known, keyof Base> & { kind: string };
export const toneOf = (item: Marked | undefined) => {
  const kind = item && kindOf(item.kind);
  return kind?.state
    ? kind.fields[kind.state]?.states?.[String((item as Marked & Record<string, unknown>)[kind.state])]?.tone
    : undefined;
};
export const troubleOf = (item: Marked | undefined): Trouble => {
  const tone = toneOf(item);
  return tone === 'bad' ? 'down' : tone === 'busy' ? 'busy' : undefined;
};
export function ItemMark({
  item,
  size = 36,
  from,
  calm,
}: {
  item: Marked;
  size?: number;
  from?: string;
  calm?: boolean;
}) {
  const state = calm ? undefined : troubleOf(item);
  if (item.kind === 'machine') return <MachineMark machine={item} size={size} from={from} state={state} />;
  const icon = kindOf(item.kind)?.icon;
  if (item.kind === 'device') return <DeviceMark device={item as unknown as Device} size={size} from={from} />;
  if (item.logo || item.kind === 'app' || !isIcon(icon))
    return <AppMark name={item.logo} label={item.name} size={size} from={from} state={state} />;
  return <Chip icon={icon} size={size} from={from} />;
}
