import type { UpdateFile } from '@labstead/protocol';
import {
  app as appKind,
  type Json,
  part as partKind,
  repoAddress,
  type SetupAnswer,
  type SetupFile,
} from '@labstead/sdk';
import type { Core } from '../core.ts';
import { messageOf } from '../problem.ts';
import type { Pending } from './checks/index.ts';
import { editsOf } from './install/run.ts';
import { type MovePlan, type Mover, moveKindOf } from './move/index.ts';
import type { Notes } from './notes/index.ts';
import type { App, Wanted } from './types.ts';

export interface Prepared {
  at: number;
  setup?: SetupAnswer;
  files: UpdateFile[];
  down: number | null;
  refusal?: string;
  closed?: string;
  issues?: { open: number; last?: number };
  move?: MovePlan;
}

export const createPrepare = (core: Core, notes: Notes, mover: Mover, now: () => number) => {
  const system = () => core.access.system('updates');
  const read = async (kind: 'app' | 'part', id: string): Promise<SetupAnswer | undefined> => {
    const source = core.plugins.able(kind, id, 'setup');
    const item = source && core.items.view(kind, id, source.connection);
    if (!source || !item) return undefined;
    return core.plugins.call<SetupAnswer>(
      source.connection,
      ['setup', 'read'],
      { item } as unknown as Json,
      { me: system() },
      { timeoutMs: 30_000 },
    );
  };
  const setupOf = async ({ app, images }: Pick<Wanted, 'app' | 'images'>) => {
    const part = images[0]?.parts[0];
    return (
      (part ? await read('part', part).catch(() => undefined) : undefined) ??
      (app ? await read('app', app).catch(() => undefined) : undefined)
    );
  };
  const closedOf = async ({ app }: Pick<Wanted, 'app'>): Promise<string | undefined> => {
    const { gitops, repo } = (app && core.items.one(appKind, app)) || {};
    if (!gitops || !repo) return undefined;
    const place = await core.repos.find(repo).catch(() => undefined);
    return place === null ? repoAddress(repo)?.host : undefined;
  };
  type Loose = Omit<UpdateFile, 'repo' | 'branch'> & { repo?: string | undefined; branch?: string | undefined };
  const hidden = ({ path, before, after, repo, branch }: Loose): UpdateFile => ({
    ...{ path, before, after },
    ...(repo && { repo }),
    ...(branch && { branch }),
  });

  const filesOf = async (app: string): Promise<UpdateFile[]> => {
    const source = core.plugins.able('app', app, 'setup');
    const item = source && core.items.view('app', app, source.connection);
    if (!item || !core.plugins.loaded(source.plugin)?.plugin.setup?.files) return [];
    const files = await core.plugins.call<SetupFile[]>(
      source.connection,
      ['setup', 'files'],
      { item } as unknown as Json,
      { me: system() },
      { timeoutMs: 30_000 },
    );
    return files
      .filter(({ writes }) => writes)
      .map(({ path, text, repo, branch }) => hidden({ path, before: text, after: text, repo, branch }));
  };

  return {
    setupOf,
    filesOf,
    setupFor: async (app: App) => {
      const parts = core.items.all(partKind).filter((part) => part.app === app.id);
      return setupOf({ app: app.id, images: parts.slice(0, 1).map(({ id }) => ({ parts: [id] })) as Wanted['images'] });
    },
    lockOf: async (wanted: Wanted) => {
      const locks = (await setupOf(wanted))?.locks;
      return wanted.type === 'chart' ? locks?.chart : locks?.image;
    },
    async make(pending: Pending, before: number | null): Promise<Prepared> {
      const { wanted, offer, releasedAt } = pending;
      const made: Prepared = { at: now(), files: [], down: null };
      if (!wanted || !offer) return made;
      const closed = await closedOf(wanted);
      if (closed) made.closed = closed;
      const setup = await setupOf(wanted);
      if (setup) made.setup = setup;
      const edits = editsOf(pending);
      const [image] = wanted.images;
      const kind = moveKindOf(image, offer.installed, offer.available);
      if (kind && image?.parts[0]) made.move = await mover.plan(kind, image.parts[0], offer.available, system());
      if (!closed)
        try {
          const plan = await core.changes.plan(
            { title: `Update ${pending.target.name}`, type: 'update', edits },
            system(),
          );
          made.files = plan.files.map(hidden);
          made.down = plan.down;
          const fault = plan.faults?.[0];
          if (fault) made.refusal = fault.text;
        } catch (fault) {
          made.refusal = messageOf(fault);
        }
      if (offer.repo && releasedAt && core.items.one(appKind, wanted.app!)) {
        const issues = await notes.issues(offer.repo, releasedAt, before, now()).catch(() => undefined);
        if (issues) made.issues = issues;
      }
      return made;
    },
  };
};
export type Prepare = ReturnType<typeof createPrepare>;
