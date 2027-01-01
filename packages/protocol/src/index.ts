import { access, login } from './access.ts';
import { assistant } from './assistant.ts';
import { boards } from './boards.ts';
import type { InputOf, OutputOf } from './call.ts';
import { plugins } from './plugins.ts';
import { settings } from './settings.ts';
import { setup } from './setup.ts';
import { space } from './space.ts';
import { store } from './store.ts';
import { things } from './things.ts';
import { updates } from './updates.ts';

export * from './access.ts';
export * from './assistant.ts';
export * from './boards.ts';
export * from './boot.ts';
export * from './call.ts';
export * from './chat.ts';
export * from './limits.ts';
export * from './live.ts';
export * from './plugins.ts';
export * from './settings.ts';
export * from './setup.ts';
export * from './space.ts';
export * from './store.ts';
export * from './things.ts';
export * from './updates.ts';

export const calls = {
  ...access,
  ...assistant,
  ...boards,
  ...login,
  ...plugins,
  ...settings,
  ...setup,
  ...space,
  ...store,
  ...things,
  ...updates,
};
export type Calls = typeof calls;
export type CallName = keyof Calls;
export type CallInput<N extends CallName> = InputOf<Calls[N]>;
export type CallOutput<N extends CallName> = OutputOf<Calls[N]>;
