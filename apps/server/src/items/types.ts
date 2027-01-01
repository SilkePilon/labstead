import type { Item } from '@labstead/sdk';
import type { Dress } from '../core.ts';
import type { Draft } from './clean.ts';
import type { Mark } from './marks.ts';

export interface Layer {
  collector: string;
  details: boolean;
  at: number;
  fresh: boolean;
  draft: Draft;
}
export interface Entry {
  kind: string;
  plugin: string;
  connection: string;
  id: string;
  name: string;
  collector: string;
  layers: Layer[];
  missing: number;
  marks: Mark[];
  keys: string[];
  order: number;
  pinned: boolean;
  home: string;
  entity: Entity | undefined;
}
export interface OwnNames {
  name?: string;
  logo?: string;
  hidden?: boolean;
}
export interface Entity {
  kind: string;
  id: string;
  created: number;
  gone: number;
  own: OwnNames;
  dress: Dress;
  bare: { name: string; logo?: string };
  entries: Entry[];
  item: Item | undefined;
  winners: Map<string, Layer>;
  uses: Set<string>;
  open: boolean;
  placed: boolean;
  signature: string;
}

export const isShown = (entry: Entry) => entry.layers.length > 0;
export const isThin = (entry: Entry) => entry.layers.length > 0 && entry.layers.every(({ details }) => details);
export const isPresent = (entry: Entry) => isShown(entry) && entry.missing === 0;
export const isAlive = (entity: Entity) => entity.entries.some((entry) => isShown(entry) && !isThin(entry));
export const isTouched = ({ own, entries }: Entity) =>
  own.name !== undefined || own.logo !== undefined || own.hidden === true || entries.some(({ pinned }) => pinned);
export const entryKey = (kind: string, connection: string, id: string) => `${kind}\0${connection}\0${id}`;
