import type { Group } from '@labstead/sdk';
import type { ReactNode } from 'react';
import type { AnyItem, StandardKind } from '../live/kinds';
import type { Size } from '../state/boards';
import type { View } from '../state/ui';
import type { IconName } from '../ui/icon';
import type { Later } from '../ui/later';

export { later } from '../ui/later';
export interface FaceProps {
  id: string;
  size: Size;
  style?: string;
  source?: string;
  kind?: string;
}
export interface Pick {
  kind: StandardKind;
  only?: (item: AnyItem) => boolean;
  lead?: (item: AnyItem, size: number) => ReactNode;
}
export const groups = [
  'General',
  'Apps',
  'Media',
  'Sites',
  'Machines',
  'Storage',
  'Network',
  'Home',
  'Git',
  'AI-generated',
] as const satisfies readonly (Group | 'AI-generated')[];
export type WidgetGroup = (typeof groups)[number];
export interface Widget {
  id: string;
  name: string;
  what: string;
  icon: IconName;
  group: WidgetGroup;
  sizes: Size[];
  styles?: [id: string, name: string][];
  reads: (StandardKind | (string & {}))[];
  measures?: string[];
  when?: () => boolean;
  pick?: Pick;
  shelf?: Size;
  warn?: 'percent' | 'heat';
  Face: Later<FaceProps>;
  view: (source?: string) => View;
}

const S: Size = '1x1';
const M: Size = '2x1';
const L: Size = '2x2';
export const sizes = { S: [S], M: [M], L: [L], SM: [S, M], ML: [M, L], SML: [S, M, L] } satisfies Record<
  string,
  Size[]
>;
export const view = (name: string, id?: string) => (): View => ({ name, id });
