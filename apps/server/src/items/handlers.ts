import type { Core, Handlers, Who } from '../core.ts';
import { Problem } from '../problem.ts';
import type { Store } from './store.ts';

export const itemHandlers = (core: Core, store: Store, tell: (kind: string, id: string) => void): Handlers => {
  const { items } = store;
  const allowed = (kind: string, id: string, { me }: Who) => {
    const item = items.one(kind, id);
    if (item && !core.access.sees(me, item)) throw new Problem(404, 'missing', 'This item no longer exists');
    core.access.check(me, 'change', kind === 'app' ? id : item?.app);
    return item;
  };
  const note = (who: Who, what: string, kind: string, id: string) => {
    const name = items.one(kind, id)?.name ?? id;
    core.audit.add({
      who: { id: who.me.id, name: who.me.name, kind: who.me.kind },
      what,
      on: { kind, id, name },
      result: 'done',
    });
  };
  return {
    'items.name': ({ kind, id, name, logo }, who) => {
      allowed(kind, id, who);
      items.rename(kind, id, { name, logo });
      tell(kind, id);
      note(who, name === undefined ? 'Change logo' : 'Rename', kind, id);
    },
    'items.hide': ({ kind, id, hidden }, who) => {
      allowed(kind, id, who);
      items.rename(kind, id, { hidden });
      tell(kind, id);
      note(who, hidden ? 'Hide' : 'Show', kind, id);
    },
    'items.join': ({ kind, ids }, who) => {
      for (const id of ids) allowed(kind, id, who);
      items.join(kind, ids);
      note(who, 'Combine', kind, ids[0]!);
    },
    'items.split': ({ kind, id }, who) => {
      allowed(kind, id, who);
      items.split(kind, id);
      note(who, 'Separate', kind, id);
    },
  };
};
