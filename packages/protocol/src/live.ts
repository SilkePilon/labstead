import type { Item } from '@labstead/sdk';
import type { Me } from './access.ts';
import type { MadeWidget, Report, TalkHead } from './assistant.ts';
import type { Board } from './boards.ts';
import type { Connection, Discovery, PluginState } from './plugins.ts';
import type { Settings } from './settings.ts';
import type { Issue, Task } from './things.ts';
import type { UpdatePolicy, UpdateRules, Waiting } from './updates.ts';

export interface Names {
  id: string;
  name?: string;
  logo?: string;
  hidden?: boolean;
}
export interface Mute {
  id: string;
  until: number;
}
export interface Collections {
  boards: Board;
  plugins: PluginState;
  connections: Connection;
  tasks: Task;
  issues: Issue;
  mutes: Mute;
  waiting: Waiting;
  made: MadeWidget;
  reports: Report;
  talks: TalkHead;
  names: Names;
  [items: `items:${string}`]: Item;
}
export interface Documents {
  settings: Settings;
  discovery: Discovery;
  me: Me;
  updates: {
    rules: UpdateRules;
    policies: Record<string, UpdatePolicy>;
    manager: 'site' | 'unknown' | string;
    checked: number | null;
    left: number;
    busy: boolean;
  };
  kinds: { id: string; state: 'none' | 'waiting' | 'ready'; count: number }[];
}
export type Topic = (keyof Collections & string) | (keyof Documents & string);

export type LiveMessage =
  | { topic: 'hello'; client: string; build: string }
  | { topic: string; reset?: boolean; set?: { id: string }[]; gone?: string[] }
  | { topic: string; doc: unknown }
  | { topic: 'pulse'; time: number };

export type TerminalInput = { type: 'size'; cols: number; rows: number } | { type: 'text'; text: string };
