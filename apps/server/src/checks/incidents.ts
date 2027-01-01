import type { Core } from '../core.ts';
import { product } from '../product.ts';

const KEEP = 90 * 86_400_000;
const MOST = 200;

interface Row {
  id: number;
  subject: string;
  name: string;
  app: string | null;
  start: number;
  ended: number | null;
  reason: string | null;
}
export const createIncidents = (core: Core) => {
  const publish = () => {
    const rows = core.db.all<Row>(
      'SELECT * FROM checks_incidents WHERE coalesce(ended, start) > ? ORDER BY start DESC LIMIT ?',
      Date.now() - KEEP,
      MOST,
    );
    core.items.apply({
      ...{ plugin: product.id, connection: 'checks', collector: 'incidents', details: false, final: true },
      items: {
        event: rows.map(({ id, name, app, start, ended, reason }) => ({
          ...{ id: `outage-${id}`, name: `${name} outage`, type: 'outage', at: start, level: 'bad' },
          ...(ended && { endedAt: ended }),
          ...(reason && { reason }),
          ...(app && { app }),
        })),
      },
    });
  };
  return {
    publish,
    current: (subject: string) =>
      core.db.get<Row>(
        'SELECT * FROM checks_incidents WHERE subject = ? AND ended IS NULL ORDER BY start DESC LIMIT 1',
        subject,
      ),
    open(
      subject: string,
      { name, app, start, reason }: { name: string; app?: string; start: number; reason?: string },
    ) {
      core.db.run(
        'INSERT INTO checks_incidents (subject, name, app, start, reason) VALUES (?, ?, ?, ?, ?)',
        ...[subject, name, app ?? null, start, reason ?? null],
      );
      publish();
    },
    close(subject: string, time: number) {
      if (
        core.db.run('UPDATE checks_incidents SET ended = ? WHERE subject = ? AND ended IS NULL', time, subject).changes
      )
        publish();
    },
    clean() {
      core.db.run('DELETE FROM checks_incidents WHERE ended < ?', Date.now() - KEEP);
    },
  };
};
export type Incidents = ReturnType<typeof createIncidents>;
