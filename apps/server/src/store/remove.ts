import type { Task } from '@labstead/protocol';
import type { Change, Json } from '@labstead/sdk';
import type { Core } from '../core.ts';
import { messageOf, Problem } from '../problem.ts';
import type { App } from './around.ts';
import { INSTALL_MS } from './install.ts';

const gone = (error: unknown) => {
  if (!/no longer exists|not found|does not exist/i.test(messageOf(error))) throw error;
};

export const createRemoving =
  (core: Core) =>
  (id: string, data: boolean, me: Parameters<Core['tasks']['start']>[0]['by']): Task => {
    const app = core.items.one('app', id) as App | undefined;
    if (!app) throw new Problem(404, 'missing', 'This app no longer exists');
    const installerOf = (plugin: string) => core.plugins.loaded(plugin)?.plugin.installer;
    const source = app.from.find(({ plugin }) => installerOf(plugin)?.remove);
    if (!source) throw new Problem(409, 'remove', `No connected plugin can remove ${app.name}`);
    const args = { item: core.items.view('app', id, source.connection) ?? app, data } as unknown as Json;
    return core.tasks.start({
      ...{ what: `Remove ${app.name}`, kind: 'change', by: me, on: { kind: 'app', id, name: app.name } },
      ...{ plugin: source.plugin, permission: 'delete', timeoutMs: INSTALL_MS, input: { data } },
      run: async ({ id: task, signal, step, note }) => {
        const actor = { me, task, signal, step, note };
        const ask = <T>(what: string) =>
          core.plugins.call<T>(source.connection, ['installer', what], args, actor, { timeoutMs: INSTALL_MS });
        if (app.gitops && installerOf(source.plugin)?.planRemove) {
          const { files, warnings } = (await ask<Json>('planRemove')) as unknown as {
            files: Change[];
            warnings: string[];
          };
          for (const warning of warnings) note(warning);
          const record = await core.changes.run({ title: `Remove ${app.name}`, type: 'remove', files }, actor);
          if (data && record.state === 'done' && core.items.one('app', id)) await ask('remove').catch(gone);
          core.plugins.refresh(source.connection);
          return { change: record.id, state: record.state, link: record.link };
        }
        await ask('remove');
        core.plugins.refresh(source.connection);
        return { data };
      },
    });
  };
