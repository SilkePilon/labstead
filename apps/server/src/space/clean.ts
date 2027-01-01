import type { SpaceUnused, Task } from '@labstead/protocol';
import type { Core, Who } from '../core.ts';
import { Problem } from '../problem.ts';
import type { Facts } from './claims.ts';
import { bytesOf, type JunkName, junkNames, junkTypes } from './junk.ts';
import type { Hands } from './machine.ts';
import { isPersonal, isWithin } from './paths.ts';
import type { RootPlan } from './roots.ts';
import { isPlain } from './script/index.ts';
import type { JunkFile, Store } from './store.ts';
import { shrink } from './tree.ts';

const SECONDS = 1800;
const MARK = '#';
const keyOf = (root: string, type: JunkName) => `${root}${MARK}${type}`;
const size = (bytes: number) =>
  bytes >= 1e12
    ? `${(bytes / 1e12).toFixed(1)} TB`
    : bytes >= 1e9
      ? `${(bytes / 1e9).toFixed(1)} GB`
      : `${Math.round(bytes / 1e6)} MB`;
const many = (count: number) => `${count} ${count === 1 ? 'file' : 'files'}`;

export const ownWaste = (store: Store): (SpaceUnused & { root: string; kind: JunkName; files: JunkFile[] })[] =>
  store.roots().flatMap(({ plan, junk }) =>
    junkTypes.flatMap((kind) => {
      const files = junk[kind];
      if (!files?.length) return [];
      const { name, reason, returns } = junkNames[kind];
      return {
        id: keyOf(plan.id, kind),
        root: plan.id,
        kind,
        files,
        name,
        reason,
        type: kind,
        bytes: bytesOf(files),
        count: files.length,
        machine: plan.machine,
        returns,
        from: 'scan' as const,
      };
    }),
  );

const mayGo = (plan: RootPlan, kind: JunkName, file: JunkFile) =>
  isPlain(file.path) &&
  (kind === 'packages') === (file.way === 'inside') &&
  (kind === 'packages' || !isPersonal(file.path)) &&
  plan.mounts.some((mount) => file.path !== mount.path && isWithin(file.path, mount.path));

export const createCleaner = (
  core: Core,
  store: Store,
  hands: Hands,
  { facts, changed, now }: { facts: () => Facts; changed: () => void; now: () => number },
) => {
  const unused = (): SpaceUnused[] => [
    ...ownWaste(store).map(({ root: _root, kind: _kind, files: _files, ...one }) => one),
    ...facts().waste.map(
      (item): SpaceUnused => ({
        id: item.id,
        name: item.name,
        reason: item.reason,
        type: item.type,
        bytes: item.size,
        count: item.items,
        machine: item.machine,
        returns: item.returns ?? false,
        from: 'plugin',
      }),
    ),
  ];

  const remove = (one: ReturnType<typeof ownWaste>[number], who: Who): Task => {
    const { me } = who;
    const known = store.root(one.root);
    if (!known) throw new Problem(404, 'missing', 'This disk is not known any more');
    const { plan } = known;
    return core.tasks.start({
      what: `Delete ${one.name.toLowerCase()} on ${plan.name}`,
      kind: 'action',
      action: 'space.clean',
      by: me,
      on: { kind: 'unused', id: one.id, name: one.name },
      input: { bytes: one.bytes, files: one.files.length },
      permission: 'delete',
      approval: core.access.rule(me, 'delete') === 'ask',
      timeoutMs: SECONDS * 2000,
      run: async (task) => {
        const actor = { me, task: task.id, signal: task.signal };
        let files = one.files.filter((file) => mayGo(plan, one.kind, file));
        if (one.kind === 'downloads') {
          task.step('Comparing with the library');
          const sure = new Set<string>();
          const PAIRS = files
            .filter((file) => file.twin && isPlain(file.twin))
            .map((file) => `copy\t${file.size}\t${file.path}\t${file.twin}`)
            .join('\n');
          for await (const row of hands.run(plan.machine, 'prove', { PAIRS }, actor, SECONDS))
            if (row.row === 'proof' && row.yes) sure.add(row.path);
          files = files.filter((file) => sure.has(file.path));
        }
        task.step(`Deleting ${many(files.length)}`);
        const gone: { path: string; bytes: number }[] = [];
        const settled = new Set<string>();
        const kept: string[] = [];
        for (const mount of plan.mounts) {
          const mine = files.filter(
            (file) =>
              isWithin(file.path, mount.path) &&
              !plan.mounts.some((other) => other.path.length > mount.path.length && isWithin(file.path, other.path)),
          );
          if (!mine.length) continue;
          const PATHS = mine
            .map((file) => `${file.way}\t${file.size}\t${Math.round(file.changed / 1000)}\t${file.path}`)
            .join('\n');
          for await (const row of hands.run(plan.machine, 'remove', { ROOT: mount.path, PATHS }, actor, SECONDS)) {
            if (row.row !== 'gone') continue;
            if (row.state === 'done') gone.push({ path: row.path, bytes: row.bytes });
            if (row.state === 'done' || row.state === 'missing' || row.state === 'changed') settled.add(row.path);
            else kept.push(row.path);
          }
        }
        const freed = gone.reduce((total, file) => total + file.bytes, 0);
        store.gone(plan.id, now(), me.id, gone);
        const fresh = store.root(plan.id);
        const tree = store.tree(plan.id);
        if (fresh) {
          const rest = (fresh.junk[one.kind] ?? []).filter((file) => !settled.has(file.path));
          store.junk(plan.id, { ...fresh.junk, [one.kind]: rest });
          store.planned({ ...fresh.plan, used: Math.max(0, fresh.plan.used - freed), free: fresh.plan.free + freed });
        }
        if (tree) {
          for (const file of gone) shrink(tree, file.path, file.bytes, 1);
          store.replant(plan.id, tree);
        }
        changed();
        const names = gone.map((file) => file.path).join(', ');
        task.note(`${many(gone.length)} deleted, ${size(freed)} free again${names && `: ${names}`}`);
        if (!gone.length && files.length) throw new Error('Nothing could be deleted');
        return { files: gone.length, bytes: freed, kept: kept.length };
      },
    });
  };

  return {
    unused,
    paths(id: string) {
      const one = ownWaste(store).find((waste) => waste.id === id);
      if (!one) throw new Problem(404, 'missing', 'The plugin of this data does not tell which files it deletes');
      return one.files.map(({ path, bytes }) => ({ path, bytes }));
    },
    async clean(ids: string[], bytes: number, who: Who): Promise<Task[]> {
      const all = unused();
      const chosen = [...new Set(ids)].map((id) => {
        const one = all.find((waste) => waste.id === id);
        if (!one) throw new Problem(404, 'missing', 'Some of this data is gone already. Check the list again');
        return one;
      });
      const total = chosen.reduce((sum, one) => sum + one.bytes, 0);
      if (total > bytes * 1.01 + 1e6)
        throw new Problem(409, 'changed', `There is more to delete now: ${size(total)}. Check the list again`);
      const own = new Map(ownWaste(store).map((one) => [one.id, one]));
      const tasks: Task[] = [];
      for (const { id, from } of chosen)
        tasks.push(
          from === 'scan'
            ? remove(own.get(id)!, who)
            : await core.tasks.act({ action: 'remove', kind: 'unused', id, input: {} }, who),
        );
      return tasks;
    },
  };
};
