import { posix } from 'node:path';
import type { SaveWay } from '@labstead/protocol';
import type { Change, Item, Json, SetupAnswer, SetupFault, Source } from '@labstead/sdk';
import { type app, type part, sameRepo } from '@labstead/sdk';
import { parseAllDocuments } from 'yaml';
import type { Actor, ChangeEdit, ChangeOrder, Core } from '../core.ts';
import { messageOf, Problem } from '../problem.ts';
import type { Checkout, Checkouts } from './checkout.ts';
import { merge3 } from './lines.ts';
import { partAt } from './places.ts';
import type { GitRepos, Place } from './repos.ts';
import { imageParts } from './summary.ts';

export type App = Item<typeof app>;
export interface Part {
  edit: ChangeEdit;
  app: App;
  source: Source;
  item: Item;
  files: Change[];
}
export interface RepoDraft {
  address: string;
  branch: string;
  place: Place;
  checkout?: Checkout;
}
export interface Draft {
  way: SaveWay;
  files: Change[];
  parts: Part[];
  repo?: RepoDraft;
  checkout?: Checkout;
  restarts: boolean;
  back: ChangeEdit[];
  faults: SetupFault[];
}

export const fileInGit = (file: SetupAnswer['file']) => (file?.repo && !file.path.startsWith('/') ? file : undefined);

const noRollback = new Set(['storage']);

export const targetOf = (core: Core, { kind = 'app', id }: Pick<ChangeEdit, 'kind' | 'id'>) => {
  const found = core.items.one(kind, id);
  if (!found) throw new Problem(404, 'missing', `This ${kind === 'part' ? 'container' : 'app'} no longer exists`);
  const owner = (kind === 'app' ? found : found.app && core.items.one('app', found.app)) as App | undefined;
  if (!owner) throw new Problem(409, 'app', `${found.name} does not belong to an app`);
  const direct = core.plugins.able(kind, id, 'setup');
  const source = direct ?? core.plugins.able('app', owner.id, 'setup');
  if (!source) throw new Problem(409, 'setup', `No connected plugin can change ${owner.name}`);
  const target = direct ? { kind, id } : { kind: 'app', id: owner.id };
  const item = core.items.view(target.kind, target.id, source.connection) ?? found;
  return { app: owner, source, item };
};

export const askSetup = <T>(
  core: Core,
  { connection }: Source,
  what: string,
  args: object,
  actor: Actor,
  timeoutMs = 60_000,
) => core.plugins.call<T>(connection, ['setup', what], args as Json, actor, { timeoutMs });
export const canSetup = (core: Core, { plugin }: Source, what: 'after' | 'check' | 'files' | 'reveal') =>
  core.plugins.loaded(plugin)?.plugin.setup?.[what] !== undefined;

const combine = (list: Change[]): Change[] => {
  const files = new Map<string, Change>();
  for (const file of list) {
    const key = `${file.repo ?? ''}\0${file.path}`;
    const known = files.get(key);
    if (!known) files.set(key, { ...file });
    else {
      const after = merge3(known.before, known.after, file.after);
      if (after === null) throw new Problem(409, 'overlap', `Two changes need the same lines of ${file.path}`);
      known.after = after;
    }
  }
  return [...files.values()].filter(({ before, after }) => before !== after);
};

const plainYaml: [pattern: RegExp, text: string][] = [
  [/must be sufficiently indented and end with a \]|Expected flow sequence to end with \]/i, 'A [ is not closed'],
  [/must be sufficiently indented and end with a \}|Expected flow map to end with \}/i, 'A { is not closed'],
  [/Missing closing ['"]/i, 'A quote is not closed'],
  [/Nested mappings are not allowed|All mapping items must start at the same column/i, 'Wrong indentation'],
  [/Implicit keys need to be on a single line|Implicit map keys need to be followed/i, 'A colon is missing'],
  [/Tabs are not allowed/i, 'Tabs are not allowed, use spaces'],
  [/Map keys must be unique/i, 'This key is there twice'],
];
const inPlainWords = (message: string) =>
  plainYaml.find(([pattern]) => pattern.test(message))?.[1] ?? message.replace(/ at line \d+, column \d+:?$/, '');

const yamlFaults = (files: Change[]): SetupFault[] =>
  files.flatMap(({ path, after }) => {
    if (!/\.ya?ml$/i.test(path) || !after) return [];
    return parseAllDocuments(after, { merge: true, logLevel: 'silent' }).flatMap((document) =>
      'errors' in document
        ? document.errors.map((error) => ({
            path,
            line: error.linePos?.[0].line,
            text: inPlainWords(error.message.split('\n', 1)[0]!),
          }))
        : [],
    );
  });

export const createDrafting = (core: Core, repos: GitRepos, checkouts: Checkouts) => {
  const digestOf = ({ kind, id }: ChangeEdit, image: string) => {
    const found =
      kind === 'part'
        ? core.items.one<typeof part>('part', id)
        : partAt(core, { app: id, repo: imageParts(image).repo });
    return /sha256:[0-9a-f]{64}/.exec(found?.digest ?? '')?.[0];
  };
  const oldImage = (edit: ChangeEdit, image: string | undefined) => {
    if (!image || !edit.change.image || image.includes('@')) return image;
    const moves = imageParts(image).tag === imageParts(edit.change.image).tag;
    const digest = moves ? digestOf(edit, image) : undefined;
    return digest ? `${image}@${digest}` : image;
  };
  const backOf = (edit: ChangeEdit, { setup }: SetupAnswer): ChangeEdit | undefined => {
    const keys = Object.keys(edit.change).filter((key) => !noRollback.has(key)) as (keyof ChangeEdit['change'])[];
    if (!keys.length) return undefined;
    const change = Object.fromEntries(
      keys.map((key) => [key, (key === 'image' ? oldImage(edit, setup.image) : setup[key]) ?? null]),
    );
    return { ...edit, change: change as ChangeEdit['change'] };
  };

  const planEdit = async (edit: ChangeEdit, actor: Actor) => {
    const { app, source, item } = targetOf(core, edit);
    const [answer, { files }] = await Promise.all([
      askSetup<SetupAnswer>(core, source, 'read', { item }, actor),
      askSetup<{ files: Change[] }>(core, source, 'plan', { item, change: edit.change }, actor),
    ]);
    const locked = Object.keys(edit.change).find((key) => answer.locks?.[key as keyof SetupAnswer['setup']]);
    if (locked) throw new Problem(409, 'locked', answer.locks![locked as keyof SetupAnswer['setup']]!);
    const restarts = answer.restarts;
    return {
      part: { edit, app, source, item, files } satisfies Part,
      back: backOf(edit, answer),
      restarts: Object.keys(edit.change).some((key) => !restarts || (restarts as string[]).includes(key)),
    };
  };

  const placeOf = async (address: string, name: string) => {
    const place = await repos.find(address);
    if (!place) throw new Problem(409, 'repo', `No connected git plugin can open the repository of ${name}`);
    if (!place.writes) throw new Problem(409, 'rights', `The key for ${place.repo} only allows reading`);
    return place;
  };

  const wayIn = (place: Place, wanted: SaveWay, order: ChangeOrder, { me }: Actor): SaveWay => {
    if (wanted === 'direct' || (wanted === 'pull' && !place.pulls && (me.kind === 'user' || order.merge)))
      return 'commit';
    if (wanted === 'pull' && !place.pulls)
      throw new Problem(
        409,
        'pulls',
        `${place.repo} has no pull requests, so a person has to make this change. Or choose commits in the settings`,
      );
    return wanted;
  };

  const inCheckout = async (files: Change[], checkout: Checkout, actor: Actor): Promise<RepoDraft | undefined> => {
    if (!checkout.remote) return undefined;
    const place = await repos.find(checkout.remote).catch(() => null);
    if (!place?.writes) return undefined;
    await Promise.all(
      files.map(async (file) => {
        const path = posix.relative(checkout.folder, file.path);
        const remote = await repos.read(checkout.remote!, path, checkout.branch).catch(() => '');
        actor.signal?.throwIfAborted();
        if (remote !== file.before)
          throw new Problem(409, 'differs', `${file.path} has changes that are not in ${place.repo}`);
      }),
    );
    return { address: checkout.remote, branch: checkout.branch, place, checkout };
  };

  return async (order: ChangeOrder, actor: Actor): Promise<Draft> => {
    const planned = await Promise.all((order.edits ?? []).map((edit) => planEdit(edit, actor)));
    const parts: Part[] = planned.map(({ part }) => part);
    const given = order.files ?? [];
    if (order.app) {
      const edit: ChangeEdit = { id: order.app, change: {} };
      parts.push({ ...targetOf(core, edit), edit, files: given });
    }
    const all = combine([...parts.flatMap(({ files }) => files), ...(order.app ? [] : given)]);
    const refreshes =
      (order.type === 'update' || order.type === 'undo') &&
      parts.length > 0 &&
      parts.every(({ edit }) => Object.keys(edit.change).join() === 'image');
    if (!all.length && refreshes)
      return {
        way: 'direct',
        files: [],
        parts: parts.map((one) => ({ ...one, files: [] })),
        faults: [],
        restarts: true,
        back: planned.flatMap(({ back }) => back ?? []),
      };
    if (!all.length) throw new Problem(409, 'same', 'Nothing changes');
    const faults = yamlFaults(all);
    if (!faults.length)
      for (const { source, item, files } of parts)
        if (canSetup(core, source, 'check'))
          faults.push(...(await askSetup<SetupFault[]>(core, source, 'check', { item, files }, actor)));

    const wanted = order.way ?? core.settings.get().save;
    const base = {
      parts,
      faults,
      restarts: order.app ? true : planned.some(({ restarts }) => restarts),
      back: planned.flatMap(({ back }) => back ?? []),
    };
    const stored = all.filter(({ repo }) => repo);
    const loose = all.filter(({ repo }) => !repo);
    if (stored.length && loose.length)
      throw new Problem(422, 'mixed', 'Some of these files are in git and some are not. Change them separately');
    if (stored.length) {
      const [{ repo, branch }] = stored as [Change & { repo: string }];
      if (stored.some((file) => !sameRepo(file.repo!, repo) || file.branch !== branch))
        throw new Problem(422, 'repos', 'These files are in different repositories. Change them separately');
      const place = await placeOf(repo, parts[0]?.app.name ?? 'these files');
      return {
        ...base,
        way: wayIn(place, wanted, order, actor),
        files: all,
        repo: { address: repo, branch: branch ?? place.branch, place },
      };
    }
    const managed = parts.find(({ app }) => app.gitops);
    if (managed)
      throw new Problem(409, 'repo', `${managed.app.name} is managed with GitOps, and its repository cannot be read`);
    const [first] = parts;
    if (!first) throw new Problem(422, 'repo', 'These files do not say in which repository they belong');
    const checkout =
      wanted === 'direct' ? null : await checkouts.of(first.app.machines?.[0], loose[0]!.path, actor).catch(() => null);
    const inside = checkout && loose.every(({ path }) => path.startsWith(`${checkout.folder}/`)) ? checkout : undefined;
    const repo = inside && (await inCheckout(loose, inside, actor));
    return {
      ...base,
      files: all,
      way: repo ? wayIn(repo.place, wanted, order, actor) : 'direct',
      ...(repo ? { repo } : {}),
      ...(inside ? { checkout: inside } : {}),
    };
  };
};
export const reasonOf = (error: unknown) =>
  error instanceof Problem ? error : new Problem(502, 'plugin', messageOf(error));
