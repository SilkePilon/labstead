import type { Issue, Task } from '@labstead/protocol';
import type { Core, Live, Who } from '../core.ts';

export const addSight = (core: Core, live: Live) => {
  const all = ({ me }: Who) => me.apps === null;
  const has = ({ me }: Who, app: string | undefined) => app !== undefined && Boolean(me.apps?.includes(app));

  const kind = (who: Who, id: string | undefined) => id === undefined || core.access.seesKind(who.me, id);

  live.filter('issues', (who, issue) => kind(who, (issue as Issue).kind));
  live.filter('tasks', (who, task) => (task as Task).by.id === who.me.id || kind(who, (task as Task).on?.kind));
  live.shape('issues', (who, issue) =>
    all(who) || has(who, issue.app ?? (issue.kind === 'app' ? issue.on : undefined)) ? issue : null,
  );
  live.shape('tasks', (who, task) =>
    all(who) || task.by.id === who.me.id || has(who, task.on?.kind === 'app' ? task.on.id : undefined) ? task : null,
  );
  live.shape('connections', (who, connection) => {
    if (!all(who) && !has(who, connection.app)) return null;
    if (core.access.rule(who.me, 'plugins') !== 'block') return connection;
    const { fault, ...rest } = connection;
    return { ...rest, fields: {}, filled: [] };
  });
};
