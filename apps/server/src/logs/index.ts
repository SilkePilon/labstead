import type { Core, Logs, Module } from '../core.ts';
import { Problem } from '../problem.ts';
import { createRead } from './read.ts';
import { addRoute } from './route.ts';
import { createScan, migrations } from './scan.ts';

const EVERY = 60_000;
const FIRST = 20_000;

export interface LogsPart extends Logs {
  ignored(): { id: string; app: string; name: string; time: number }[];
  module: Module;
}

export const createLogs = (core: Core): LogsPart => {
  core.db.migrate(migrations);
  const log = core.log('logs');
  const read = createRead(core);
  const scan = createScan(core, read);
  const stops: (() => void)[] = [];
  const work = () => void scan.work().catch((error) => log.error('The logs could not be scanned', { error }));
  const part: LogsPart = {
    read: async function* (kind, id, query, actor) {
      for await (const { time, text, level, from } of read(kind, id, query, actor))
        yield { time, text, level, ...(from && { from }) };
    },
    ignore(id, ignored) {
      if (!ignored) return scan.unignore(id);
      const own = core.items.one('logError', id)?.from[0]?.id ?? id;
      if (!scan.ignore(own)) throw new Problem(404, 'missing', 'This error no longer exists');
    },
    ignored: scan.ignored,
    module: {
      name: 'logs',
      start() {
        addRoute(core, read);
        core.api.handle({ 'logs.ignore': ({ id, ignored }) => part.ignore(id, ignored) });
        scan.publish();
        const first = setTimeout(work, FIRST).unref();
        const timer = setInterval(work, EVERY).unref();
        stops.push(
          () => clearTimeout(first),
          () => clearInterval(timer),
        );
      },
      stop() {
        for (const stop of stops.splice(0)) stop();
        scan.save();
      },
    },
  };
  return part;
};
