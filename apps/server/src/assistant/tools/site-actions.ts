import type { ActionEntry } from '@labstead/protocol';
import { duration, flag } from '@labstead/sdk';
import type { Core, Who } from '../../core.ts';

const FOREVER = 10 * 365 * 86_400_000;
export interface SiteAction extends ActionEntry {
  on: string;
  perform(core: Core, id: string, input: Record<string, unknown>, who: Who): Promise<unknown>;
}

export const siteActions: SiteAction[] = [
  {
    id: 'install',
    name: 'Install update',
    what: 'Installs the update now, with all checks and a rollback when it fails',
    icon: 'update',
    on: 'update',
    permission: 'updates',
    rule: 'ask',
    input: { window: flag({ optional: true, what: 'True to wait for the maintenance window' }) },
    when: { state: ['review', 'ready', 'scheduled', 'failed', 'skipped'] },
    perform: (core, id, input, who) =>
      core.api.call('updates.install', { ids: [id], when: input.window === true ? 'window' : 'now' }, who),
  },
  {
    id: 'skip',
    name: 'Skip update',
    what: 'Leaves this version out. The next version is offered again',
    icon: 'close',
    on: 'update',
    permission: 'updates',
    rule: 'ask',
    when: { state: ['review', 'ready', 'scheduled', 'failed'] },
    perform: (core, id, _, who) => core.api.call('updates.skip', { id, skip: true }, who),
  },
  {
    id: 'undo',
    name: 'Roll back update',
    what: 'Puts the version from before the update back',
    icon: 'undo',
    on: 'update',
    permission: 'updates',
    rule: 'ask',
    strong: true,
    when: { state: ['installed', 'failed'] },
    perform: (core, id, _, who) => core.api.call('updates.undo', { id }, who),
  },
  {
    id: 'mute',
    name: 'Mute issue',
    icon: 'mute',
    on: 'issue',
    permission: 'alerts',
    rule: 'allow',
    input: { time: duration({ optional: true, what: 'In milliseconds. Until it is unmuted when left out' }) },
    perform: (core, id, input, who) =>
      core.api.call(
        'alerts.mute',
        { id, until: Date.now() + (typeof input.time === 'number' ? input.time : FOREVER) },
        who,
      ),
  },
];
export const siteAction = (kind: string, id: string) =>
  siteActions.find((action) => action.on === kind && action.id === id);
