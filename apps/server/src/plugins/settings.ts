import type { PluginEntry } from '@labstead/protocol';
import type { Json } from '@labstead/sdk';
import { cleanInput } from '../tasks/input.ts';

export const cleanSettings = (entry: PluginEntry, given: Record<string, unknown>): Record<string, Json> =>
  cleanInput(entry.settings, given, { partial: true });
