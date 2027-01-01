import type { Me, Way } from './access.ts';
import type { Board } from './boards.ts';
import type { ActionEntry, PluginEntry, PluginState } from './plugins.ts';
import type { Settings } from './settings.ts';

export interface Site {
  id: string;
  name: string;
  online: boolean;
}
export interface Look {
  name: string;
  accent: string;
  ground: 'glow' | 'soft' | 'plain';
}
export interface Place {
  secure: boolean;
  passkeys: boolean;
  base: string;
  kept: boolean;
}
export type Boot = Place &
  (
    | { state: 'claim'; code: boolean; log: string | null; look: Look }
    | { state: 'login'; look: Look; ways: Way[]; provider: string | null }
    | { state: 'address'; look: Look; host: string; me: Me }
    | {
        state: 'setup' | 'ready';
        look: Look;
        me: Me;
        site: string;
        sites: Site[];
        settings: Settings;
        boards: Board[];
        catalog: PluginEntry[];
        actions: ActionEntry[];
        plugins: PluginState[];
        version: string;
        build: string;
        demo: boolean;
        push: string | null;
      }
  );
