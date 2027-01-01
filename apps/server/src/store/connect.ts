import type { Actor, Core } from '../core.ts';
import { messageOf } from '../problem.ts';
import { type App, type Around, imagePath } from './around.ts';

const addressField = (core: Core, plugin: string) =>
  Object.entries(core.plugins.loaded(plugin)?.plugin.connect?.fields ?? {}).find(
    ([, { type }]) => type === 'address',
  )?.[0];

export const createConnecting = (core: Core, around: Around) => {
  const pluginsFor = (app: App) => {
    const images = new Set(
      around.parts().flatMap((one) => (one.app === app.id && one.image ? [imagePath(one.image)] : [])),
    );
    return core.plugins
      .finds()
      .filter(({ finds }) => finds.some((find) => find.images?.some((image) => images.has(imagePath(image)))))
      .map(({ plugin, finds }) => ({ plugin, unlocks: finds.some(({ unlock }) => unlock?.length) }));
  };
  return async (app: App, given: Record<string, Record<string, string>>, address: string, actor: Actor) => {
    if (core.access.rule(actor.me, 'plugins') !== 'allow') return [];
    const connected: string[] = [];
    for (const { plugin, unlocks } of pluginsFor(app)) {
      if (core.plugins.connections().some((one) => one.plugin === plugin && one.app === app.id)) continue;
      const name = core.plugins.loaded(plugin)!.entry.name;
      const field = addressField(core, plugin);
      const fields = { ...(field ? { [field]: address } : {}), ...given[plugin] };
      actor.step?.(`Connecting ${name}…`);
      try {
        await (unlocks && !given[plugin]
          ? core.plugins.unlock({ plugin, app: app.id, fields, by: actor.me })
          : core.plugins.connect({ plugin, app: app.id, fields, from: 'found' }));
        connected.push(plugin);
      } catch (error) {
        actor.note?.(`${name} could not be connected: ${messageOf(error)}`);
      }
    }
    return connected;
  };
};
