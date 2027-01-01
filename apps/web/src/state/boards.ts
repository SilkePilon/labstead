import type { Board, Placed, Size } from '@labstead/protocol';
import type { IconName } from '../ui/icon';

export type { Board, Placed, Size, Wishes } from '@labstead/protocol';
export const spanOf = (size: Size) => size.split('x').map(Number) as [number, number];

const sizes: Record<string, Size> = { '-': '1x1', '': '2x1', '+': '2x2' };
export function read(board: string, line: string): Placed[] {
  const seen = new Map<string, number>();
  return line
    .trim()
    .split(/[\s|]+/)
    .filter(Boolean)
    .map((word) => {
      const [, kind, mark, source, style] = /^([a-zA-Z]+)([-+]?)(?:@([\w-]+))?(?:#(\w+))?$/.exec(word)!;
      const key = [board, kind, source, style].filter(Boolean).join('-');
      const count = seen.get(key) ?? 0;
      seen.set(key, count + 1);
      return {
        id: count ? `${key}-${count}` : key,
        kind: kind!,
        size: sizes[mark!]!,
        ...(source ? { source } : {}),
        ...(style ? { style } : {}),
      };
    });
}
export const iconOf = (board: Board) => (board.icon ?? 'pods') as IconName;
export const pageIcons: IconName[] = [
  'home',
  'play',
  'globe',
  'server',
  'database',
  'branch',
  'pods',
  'shield',
  'drive',
  'network',
  'cpu',
  'chart',
  'bell',
  'clock',
  'lock',
  'bug',
  'power',
  'leaf',
  'film',
  'music',
  'calendar',
  'terminal',
  'flow',
  'ai',
  'people',
];
