import type { Change } from '@labstead/sdk';
import { z } from 'zod';
import { call, read } from './call.ts';
import type { Task } from './things.ts';

export interface StoreApp {
  id: string;
  name: string;
  logo?: string;
  group: string;
  what: string;
  link: string;
  arch: string[];
  memory: number;
  plugin?: string;
  installed?: string;
}
export interface StoreField {
  id: string;
  label: string;
  type: 'text' | 'secret' | 'folder' | 'port' | 'choice' | 'flag';
  choices?: string[];
  default?: string;
  optional: boolean;
  note?: string;
}
export interface StoreTarget {
  id: string;
  name: string;
  logo?: string;
  plugin: string;
}
export interface StoreWant {
  what: string;
  why: string;
  must: boolean;
  here: { id: string; name: string }[];
  choices: { id: string; name: string; logo?: string }[];
}
export interface StoreDetails {
  app: StoreApp;
  fields: StoreField[];
  targets: StoreTarget[];
  notes: string[];
  wants: StoreWant[];
}
const values = z.record(z.string().max(80), z.string().max(4000));
const order = z.object({ id: z.string().max(80), target: z.string().max(400), values });
export const store = {
  'store.apps': read<StoreApp[]>('status', 'Lists the apps that can be installed')(z.object({})),
  'store.app': read<StoreDetails>(
    'install',
    'Reads one app that can be installed, with its settings and places to install it',
  )(z.object({ id: z.string().max(80), target: z.string().max(400).optional() })),
  'store.plan': call<{ files: Change[]; warnings: string[] }>(
    'install',
    'Shows the files an installation would write, without installing',
  )(order),
  'store.install': call<Task>('install', 'Installs an app')(order),
  'store.remove': call<Task>(
    'delete',
    'Removes an app, with or without its data',
  )(z.object({ app: z.string().max(300), data: z.boolean() })),
};
