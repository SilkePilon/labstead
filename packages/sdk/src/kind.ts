import type { Fields, Values } from './fields.ts';
import type { ActionPermission, Permission } from './permissions.ts';

export const groups = ['General', 'Apps', 'Media', 'Sites', 'Machines', 'Storage', 'Network', 'Home', 'Git'] as const;
export type Group = (typeof groups)[number];

export interface Watchdog {
  field: string;
  above?: number;
  below?: number;
  is?: string[];
  within?: string;
  life?: string;
  sum?: boolean;
  for?: string;
  limit?: string;
  title: string;
  why?: string;
  tone: 'look' | 'bad';
  fix?: string;
}

export interface ActionInfo {
  name: string;
  what?: string;
  icon?: string;
  permission: ActionPermission;
  input?: Fields;
  confirm?: string;
  busy?: string;
  done?: string;
  strong?: boolean;
}

export interface KindInfo<F extends Fields = Fields, A extends Actions = Actions> {
  id: string;
  name: string;
  plural: string;
  what: string;
  icon: string;
  group: Group;
  fields: F;
  state?: string;
  facts?: string[];
  single?: boolean;
  same?: { sure: string[]; likely?: string[]; with?: string[] };
  brief?: boolean;
  watch?: Record<string, Watchdog>;
  actions?: A;
  permission?: Permission | Permission[];
}
export const permissionsOf = ({ permission = 'status' }: Pick<KindInfo, 'permission'>): Permission[] =>
  Array.isArray(permission) ? permission : [permission];
export type Actions = Record<string, ActionInfo>;
export type Kind<F extends Fields = Fields, A extends Actions = Actions> = KindInfo<F, A>;

export interface Base {
  id: string;
  name: string;
  link?: string;
  logo?: string;
  app?: string;
  machine?: string;
  cannot?: string[];
}
export type Draft<K> = K extends { fields: infer F extends Fields } ? Base & Values<F> : never;

export interface Source {
  plugin: string;
  connection: string;
  id: string;
}
export type Item<K = Kind> = Draft<K> & { kind: string; from: Source[]; seen: number; lost?: number };

interface Named<F extends Fields> {
  state?: keyof F & string;
  facts?: (keyof F & string)[];
  same?: { sure: (keyof F & string)[]; likely?: (keyof F & string)[]; with?: (keyof F & string)[] };
}
export const defineKind = <const F extends Fields, const A extends Actions = {}>(
  info: Kind<F, A> & Named<F>,
): Kind<F, A> => info;
