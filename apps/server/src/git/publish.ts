import type { change, Draft, Json } from '@labstead/sdk';
import type { Core } from '../core.ts';
import type { Engine } from './engine.ts';
import { summaryOf } from './history.ts';
import type { Labels } from './labels.ts';
import type { Kept } from './records.ts';
import type { Running } from './running.ts';
import { imageParts, versionOf } from './summary.ts';
import { nameOf } from './view.ts';

type Item = Draft<typeof change>;
const SINCE_MS = 30 * 86_400_000;
const MOST = 200;
export const SITE = 'site';

const ofRecord = (core: Core, record: Kept): Item[] => {
  const [app] = record.apps;
  const summary = summaryOf(record, app ? nameOf(core, app) : record.title);
  return [
    {
      id: record.id,
      name: record.title,
      app,
      link: record.link,
      at: record.ended ?? record.started,
      author: record.by.name,
      automatic: record.by.kind === 'automation',
      type: record.type,
      before: summary.type === 'update' ? summary.from : undefined,
      after: summary.type === 'update' ? summary.to : undefined,
      commit: record.commit,
      branch: record.commit ? record.into : undefined,
      undoneAt: record.undone,
    },
  ];
};

export const createPublisher = (core: Core, engine: Engine, running: Running, labels: Labels) => {
  let timer: NodeJS.Timeout | undefined;
  const publish = () => {
    timer = undefined;
    const since = Date.now() - SINCE_MS;
    const records = engine.records.list({ since }).filter(({ state }) => state === 'done');
    const written = new Set(
      records
        .flatMap(({ files }) => files.flatMap(({ after }) => after.match(/image:\s*\S+/g) ?? []))
        .map((line) => versionOf(line.replace(/^image:\s*["']?/, '').replace(/["']$/, ''))),
    );
    const images = core.items
      .all('app')
      .flatMap(({ id }) => running.list(id, since))
      .filter((seen) => !written.has(versionOf(seen.after)))
      .map(
        (seen): Item => ({
          id: seen.id,
          name: `Update ${imageParts(seen.after).name}`,
          app: seen.app,
          at: seen.time,
          author: core.plugins.loaded(seen.plugin)?.entry.name ?? seen.plugin,
          automatic: true,
          type: 'update',
          before: versionOf(seen.before),
          after: versionOf(seen.after),
        }),
      );
    const own = new Set(records.flatMap(({ commit }) => commit ?? []));
    const commits = labels.list(since).filter(({ commit }) => !own.has(commit!));
    const list = [...records.flatMap((record) => ofRecord(core, record)), ...images, ...commits]
      .sort((a, b) => b.at - a.at)
      .slice(0, MOST);
    core.items.apply({
      plugin: SITE,
      connection: SITE,
      collector: 'changes',
      details: false,
      items: { change: JSON.parse(JSON.stringify(list)) as Json[] },
    });
  };
  return {
    soon() {
      timer ??= setTimeout(publish, 500).unref();
    },
    stop: () => clearTimeout(timer),
  };
};
