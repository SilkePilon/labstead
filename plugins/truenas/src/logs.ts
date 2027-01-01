import type { Item, LogLine, LogQuery } from '@labstead/sdk';
import type { NasLab } from './options.ts';
import { openSession } from './session.ts';
import type { App } from './shapes.ts';

const QUIET_ROUNDS = 5;
const ROUND = '200ms';

interface Line {
  data: string;
  timestamp: string | null;
}

export async function* readLogs(
  lab: NasLab,
  { item, query }: { item: Item; query: LogQuery },
): AsyncGenerator<LogLine> {
  const ready: LogLine[] = [];
  const places = new Map<string, string>();
  const session = await openSession(lab, ({ collection, fields }) => {
    const from = places.get(collection);
    if (from === undefined) return;
    const { data, timestamp } = fields as Line;
    const time = timestamp ? Date.parse(timestamp) : Number.NaN;
    ready.push({ text: data.trimEnd(), from, ...(Number.isNaN(time) ? {} : { time }) });
  });
  try {
    const [app] = await session.call<App[]>('app.query', [['id', '=', item.id]]);
    for (const { id, service_name: name } of app?.active_workloads.container_details ?? []) {
      const options = { app_name: item.id, container_id: id, tail_lines: query.lines ?? 200 };
      const place = `app.container_log_follow:${JSON.stringify(options)}`;
      places.set(place, name);
      await session.call('core.subscribe', place);
    }
    for (let quiet = 0; session.open && places.size > 0 && (query.follow || quiet < QUIET_ROUNDS); ) {
      quiet = ready.length > 0 ? 0 : quiet + 1;
      yield* ready.splice(0);
      await lab.sleep(ROUND);
    }
  } finally {
    session.close();
  }
}
