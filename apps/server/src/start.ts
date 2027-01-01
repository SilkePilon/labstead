import { rmSync } from 'node:fs';
import { createAccess } from './access/index.ts';
import { createAudit } from './audit/index.ts';
import { createAuth } from './auth/index.ts';
import { createBoards } from './boards/index.ts';
import { createBoot } from './boot.ts';
import { createBus } from './bus.ts';
import type { Config } from './config.ts';
import type { Core, Module } from './core.ts';
import { dbPath, openDb, prepareFolder } from './db/index.ts';
import { isKept } from './db/kept.ts';
import type { Foundation } from './foundation.ts';
import { createApi } from './http/api.ts';
import { createLogos } from './http/logos.ts';
import { createServer } from './http/server.ts';
import { createLive } from './live/index.ts';
import { createLog } from './log.ts';
import { messageOf, Problem } from './problem.ts';
import { createSecrets } from './secrets/index.ts';
import { createSettings } from './settings/index.ts';

export type PartName = 'items' | 'plugins' | 'tasks' | 'series' | 'alerts' | 'logs' | 'checks' | 'repos' | 'changes';
export type Made<Name extends PartName> = Core[Name] | (Core[Name] & { module: Module });
export type PartList = { [Name in PartName]?: (core: Core) => Made<Name> };
export type ModuleMaker = (core: Core) => Module;
export interface Running {
  core: Foundation;
  port: number;
  stop(): Promise<void>;
}
const STOP_AFTER = 4000;
const names: PartName[] = ['items', 'series', 'plugins', 'tasks', 'alerts', 'logs', 'checks', 'repos', 'changes'];

const within = (work: Promise<void> | void, ms: number) =>
  new Promise<void>((done, fail) => {
    const timer = setTimeout(() => fail(new Error(`took longer than ${ms / 1000} s`)), ms);
    Promise.resolve(work)
      .then(done, fail)
      .finally(() => clearTimeout(timer));
  });
const emptyCore = (config: Config, write?: (line: string) => void) => {
  const core = { config, log: createLog(config.logLevel, write) } as Foundation;
  for (const name of names) {
    Object.defineProperty(core, name, {
      configurable: true,
      enumerable: true,
      get() {
        throw new Problem(503, 'part', `The part ${name} of the server is not ready`);
      },
    });
  }
  return core;
};

export const start = async (
  config: Config,
  parts: PartList,
  makers: ModuleMaker[],
  write?: (line: string) => void,
): Promise<Running> => {
  const core = emptyCore(config, write);
  const log = core.log('start');
  prepareFolder(config.data);
  const path = dbPath(config.data, config.demo !== null);
  if (config.demo) for (const end of ['', '-wal', '-shm']) rmSync(path + end, { force: true });
  core.db = openDb(path);
  if (!config.demo && !isKept(config.data))
    log.warn(
      `The data folder ${config.data} is not on a volume. Accounts, keys and history are LOST when this container is replaced. Mount a folder or volume at ${config.data}`,
    );
  const started: Module[] = [];
  let stopping: Promise<void> | null = null;
  const stop = () =>
    (stopping ??= (async () => {
      for (const module of started.reverse()) {
        try {
          await within(module.stop?.(core), module.name === 'http' ? STOP_AFTER * 2 : STOP_AFTER);
        } catch (error) {
          log.warn('A part did not stop cleanly', { part: module.name, error });
        }
      }
      core.db.close();
    })());

  try {
    core.bus = createBus(core);
    core.secrets = createSecrets(config.data, config.secret);
    core.settings = createSettings(core);
    core.access = createAccess(core);
    core.audit = createAudit(core);
    core.api = createApi(core);
    core.live = createLive(core);
    core.logos = createLogos(core);
    core.auth = createAuth(core);
    core.boards = createBoards(core);
    core.boot = createBoot(core, config.demo !== null || isKept(config.data));
    core.api.handle({
      'settings.save': (patch, who) => {
        const saved = core.settings.save(patch);
        core.audit.add({ who: who.me, what: `Changed the settings ${Object.keys(patch).join(', ')}`, result: 'done' });
        return saved;
      },
      'settings.file': () => ({ text: core.settings.text() }),
      'settings.check': ({ text }) => core.settings.check(text),
      'settings.apply': async ({ text }, who) => {
        const { changes } = core.settings.check(text);
        const answer = await core.settings.apply(text, who);
        if (!answer.faults.length && changes.length)
          core.audit.add({ who: who.me, what: 'Applied homelab.yaml', note: changes.join('\n'), result: 'done' });
        return answer;
      },
    });
    const own: Module[] = [core.live.module, core.auth.module, core.boards.module];
    const more: Module[] = [];
    for (const name of names) {
      const make = parts[name];
      if (!make) continue;
      const part = make(core);
      Object.defineProperty(core, name, { value: part, enumerable: true });
      if ('module' in part) more.push(part.module as Module);
    }
    more.push(...makers.map((make) => make(core)));
    core.db.settle(config.version);
    if (config.demo && !core.access.owner()) {
      core.access.add({ id: 'owner', kind: 'user', name: 'Alex', level: 'owner' });
      core.settings.finish();
    }
    const server = createServer(core);
    for (const module of [...own, ...more, server]) {
      started.push(module);
      await module.start?.(core);
    }
    log.debug('Started', { parts: started.map((module) => module.name).join(', ') });
    return { core, port: server.port(), stop };
  } catch (error) {
    log.debug('The start was stopped', { error: messageOf(error) });
    await stop();
    throw error;
  }
};
