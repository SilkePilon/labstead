import type { Board, ImportResult, Placed } from '@labstead/protocol';
import type { ImportedLink } from '@labstead/sdk';
import type { Core, Who } from '../../core.ts';
import { messageOf } from '../../problem.ts';
import { sameAddress } from '../importers/read/address.ts';
import { inTurn } from '../work.ts';
import type { Plan, PlannedConnection } from './plan.ts';

const WAIT = 8000;
const LINKS = 'links';

export interface LinkRow {
  name: string;
  address: string;
  logo?: string;
  about?: string;
  app?: string;
}
export interface CheckStore {
  list(): { target: string }[];
  save(check: { name: string; target: string; every?: number }): { id: string };
  pause(id: string, paused: boolean): void;
}
interface Needs {
  core: Core;
  checks: CheckStore | undefined;
}

export const readLinks = (core: Core): LinkRow[] => (core.plugins.state(LINKS)?.settings.list ?? []) as LinkRow[];

export const createApply = ({ core, checks }: Needs) => {
  const appFor = (link: ImportedLink, plan: Plan) =>
    plan.apps.find((one) => one.link === link)?.app?.id ??
    core.items.all('app').find((app) => app.link && link.address && sameAddress(app.link, link.address))?.id ??
    core.items.find('app', { address: link.inner ?? link.address })?.id ??
    core.items.all('part').find((part) => link.container && part.name === link.container)?.app;

  async function saveLinks(plan: Plan, who: Who): Promise<number> {
    const now = readLinks(core);
    const extra: LinkRow[] = [
      ...plan.links.map(({ name, address, logo, about }) => ({
        name,
        address,
        ...(logo ? { logo } : {}),
        ...(about ? { about } : {}),
      })),
      ...plan.apps.flatMap(({ app, address, link }) => (address ? [{ name: link.name, address, app: app!.id }] : [])),
    ].filter((row) => !now.some((one) => sameAddress(one.address, row.address)));
    if (extra.length === 0) return 0;
    await core.plugins.turn(LINKS, true);
    await core.api.call('plugins.settings', { id: LINKS, settings: { list: [...now, ...extra] } }, who);
    const waited = Date.now() + WAIT;
    const shown = () =>
      plan.links.every(({ address }) =>
        core.items.all('app').some((app) => app.link && sameAddress(app.link, address)),
      );
    while (!shown() && Date.now() < waited) await new Promise((done) => setTimeout(done, 100));
    return extra.length;
  }

  function savePages(tool: string, plan: Plan): number {
    let made = 0;
    for (const [index, { name, items }] of plan.pages.entries()) {
      const id = `${tool}-${index + 1}`;
      if (core.boards.all().some((board) => board.id === id)) continue;
      const apps = [...new Set(items.flatMap((item) => appFor(item, plan) ?? []))];
      if (apps.length === 0) continue;
      const widgets: Placed[] = apps
        .slice(0, 120)
        .map((app) => ({ id: `app-${app}`.slice(0, 120), kind: 'app', size: '1x1', source: app }));
      const board: Board = { id, name: name.slice(0, 40), icon: 'apps', widgets };
      core.boards.put(board);
      made++;
    }
    return made;
  }

  return async (
    tool: { id: string; name: string },
    plan: Plan,
    ready: PlannedConnection[],
    who: Who,
  ): Promise<ImportResult> => {
    const done: string[] = [];
    const failed: string[] = [];
    const count = (number: number, one: string, more = `${one}s`) =>
      number > 0 && done.push(`${number} ${number === 1 ? one : more}`);
    const attempt = async (what: string, work: () => Promise<number> | number) => {
      try {
        return await work();
      } catch (error) {
        failed.push(`${what}: ${messageOf(error)}`);
        return 0;
      }
    };

    let renamed = 0;
    for (const { app, name, logo } of plan.apps) {
      if (!name && !logo) continue;
      renamed += await attempt(app!.name, () => {
        core.items.rename('app', app!.id, { ...(name ? { name } : {}), ...(logo ? { logo } : {}) });
        return 1;
      });
    }
    count(renamed, 'name');
    const connected = await inTurn(ready, 3, ({ entry, fields, name, app }) =>
      attempt(name, async () => {
        const made = await core.plugins.connect({
          plugin: entry!.id,
          name,
          fields,
          from: 'import',
          ...(app ? { app } : {}),
        });
        if (made.state === 'failed' || made.state === 'refused') throw new Error(made.fault ?? 'No answer');
        return 1;
      }),
    );
    count(
      connected.reduce<number>((sum, one) => sum + one, 0),
      'connection',
    );
    count(await attempt('Links', () => saveLinks(plan, who)), 'link');
    let saved = 0;
    for (const { name, target, every, paused } of checks ? plan.checks : [])
      saved += await attempt(name, () => {
        const { id } = checks!.save({ name, target, ...(every ? { every: every * 1000 } : {}) });
        if (paused) checks!.pause(id, true);
        return 1;
      });
    count(saved, 'check');
    count(await attempt('Pages', () => savePages(tool.id, plan)), 'page');
    let ruled = 0;
    if (plan.rules.length) {
      const tracked = await core.api.call('updates.tracked', {}, who).catch(() => null);
      if (!tracked) failed.push('Update rules: updates are not ready yet');
      for (const { app, name, how, pin } of tracked ? plan.rules : []) {
        const target = tracked!.find((one) => one.target.kind === 'app' && one.target.id === app);
        if (!target) continue;
        ruled += await attempt(name, async () => {
          await core.api.call(
            'updates.policy',
            { id: target.id, policy: { ...target.policy, how, ...(pin ? { pin } : {}) } },
            who,
          );
          return 1;
        });
      }
    }
    count(ruled, 'update rule');
    core.audit.add({
      who: who.me,
      what: `Imported from ${tool.name}`,
      result: failed.length && !done.length ? 'failed' : 'done',
      ...(done.length ? { note: done.join(', ') } : {}),
    });
    return { done, failed };
  };
};
