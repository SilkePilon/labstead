import { createHash } from 'node:crypto';
import type { AppFile, FileEdit, Me, PendingChange, SetupView } from '@labstead/protocol';
import {
  type app,
  type Change,
  type PullName,
  type part,
  recommendedMemory,
  type Setup,
  type SetupAnswer,
  type SetupFile,
} from '@labstead/sdk';
import type { Core, Repos } from '../core.ts';
import { Problem } from '../problem.ts';
import { type App, askSetup, canSetup, fileInGit, targetOf } from './draft.ts';
import type { Engine } from './engine.ts';
import { hideSecrets, isSecretName } from './hide.ts';
import { imageParts } from './summary.ts';

const DAYS = 7;
const keys: (keyof Setup)[] = [
  'image',
  'chart',
  'memory',
  'reserved',
  'cpu',
  'wait',
  'replicas',
  'restart',
  'reach',
  'machines',
  'storage',
  'variables',
];

const versionOfText = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 24);
const highest = (list: (number | null | undefined)[]) => {
  const known = list.filter((value): value is number => typeof value === 'number');
  return known.length ? Math.max(...known) : null;
};

export const createView = (core: Core, repos: Repos, engine: Engine) => {
  const mayRead = (me: Me, id: string) => core.access.rule(me, 'secrets', id) === 'allow';

  const useOf = (found: App, image: string | undefined) => {
    const all = core.items.all<typeof part>('part').filter((one) => one.app === found.id);
    const repo = image && imageParts(image).repo;
    const main = all.filter((one) => one.image && imageParts(one.image).repo === repo);
    const parts = main.length ? main : all;
    const alone = new Set(all.map((one) => one.image && imageParts(one.image).repo)).size <= 1;
    const copies = Math.max(1, parts.length);
    const use = (field: 'memory' | 'cpu') => {
      const whole = core.series.peak('app', found.id, field, DAYS);
      const now = highest(parts.map((one) => one[field]));
      return {
        peak: highest([
          ...parts.map(({ id }) => core.series.peak('part', id, field, DAYS)),
          alone && whole !== null ? whole / copies : null,
        ]),
        now: now ?? (alone ? (found[field] ?? null) : null),
      };
    };
    const memory = use('memory');
    return {
      memory: { ...memory, advice: memory.peak === null ? null : recommendedMemory(memory.peak) },
      cpu: use('cpu'),
    };
  };

  const pendingOf = (id: string, me: Me): PendingChange | undefined => {
    const [record] = engine.records.list({ app: id, open: true });
    if (!record) return undefined;
    const open = mayRead(me, id);
    const shown = (text: string) => (open ? text : hideSecrets(text).text);
    const edit = record.edits.find((one) => one.id === id)?.change ?? {};
    return {
      id: record.id,
      title: record.title,
      change: open || !edit.variables ? edit : { ...edit, variables: edit.variables.map(hideValue) },
      files: record.files.map((file) => ({ ...file, before: shown(file.before), after: shown(file.after) })),
      state: record.state === 'writing' ? 'opening' : (record.state as PendingChange['state']),
      ...(record.pull ? { pull: record.pull } : {}),
      task: record.task,
      since: record.started,
    };
  };
  const hideValue = <V extends { name: string; value?: string; secret?: string }>(variable: V): V =>
    variable.value && !variable.secret && isSecretName(variable.name)
      ? { ...variable, value: undefined, secret: 'Hidden value' }
      : variable;

  const wayOf = async (
    found: App,
    answer: SetupAnswer,
  ): Promise<{ way: SetupView['way']; pulls?: PullName | null; fault?: string }> => {
    const wanted = core.settings.get().save;
    const address = fileInGit(answer.file)?.repo ?? (found.gitops ? found.repo : undefined);
    if (address || found.gitops) {
      const way = wanted === 'direct' ? 'commit' : wanted;
      if (!address) return { way, fault: 'The repository is not known' };
      const place = await repos.find(address).catch(() => null);
      if (!place) return { way, fault: 'The repository is not connected' };
      const own = { way: way === 'pull' && !place.pulls ? ('commit' as const) : way, pulls: place.pulls };
      return place.writes ? own : { ...own, fault: 'The key for the repository only allows reading' };
    }
    if (wanted === 'direct') return { way: 'direct' };
    const checkout = await engine.checkouts
      .of(found.machines?.[0], answer.file?.path ?? found.file, { me: core.access.system('git') })
      .catch(() => null);
    const place = checkout?.remote ? await repos.find(checkout.remote).catch(() => null) : null;
    if (!place?.writes) return { way: 'direct' };
    return { way: wanted === 'pull' && !place.pulls ? 'commit' : wanted, pulls: place.pulls };
  };

  const filesOf = async (id: string, me: Me): Promise<SetupFile[]> => {
    const { source, item, app: found } = targetOf(core, { id });
    if (!canSetup(core, source, 'files')) throw new Problem(409, 'files', `The files of ${found.name} cannot be read`);
    return askSetup<SetupFile[]>(core, source, 'files', { item }, { me });
  };

  return {
    async setup(id: string, me: Me): Promise<SetupView> {
      const { source, item, app: found } = targetOf(core, { id });
      const answer = await askSetup<SetupAnswer>(core, source, 'read', { item }, { me });
      const { way, pulls, fault } = await wayOf(found, answer);
      const file = answer.file ?? (found.file ? { path: found.file, repo: found.repo } : undefined);
      const { setup } = answer;
      const variables = mayRead(me, id) ? setup.variables : setup.variables?.map(hideValue);
      return {
        setup: { ...setup, ...(variables ? { variables } : {}) },
        locks: fault ? Object.fromEntries(keys.map((key) => [key, fault])) : (answer.locks ?? {}),
        machineLocks: answer.machineLocks ?? {},
        restarts: answer.restarts ?? keys,
        way,
        ...(pulls === undefined ? {} : { pulls }),
        pending: pendingOf(id, me),
        ...(file ? { file: { path: file.path, repo: file.repo } } : {}),
        use: useOf(found, setup.image),
      };
    },
    async files(id: string, me: Me): Promise<AppFile[]> {
      const files = await filesOf(id, me);
      return files.map(({ path, text, repo, writes }) => {
        const shown = mayRead(me, id) ? { text, hidden: [] } : hideSecrets(text);
        return { path, ...shown, version: versionOfText(text), ...(repo ? { repo } : {}), writes };
      });
    },
    async changed(id: string, edits: FileEdit[], me: Me): Promise<Change[]> {
      const files = await filesOf(id, me);
      return edits.map(({ path, version, text }) => {
        const file = files.find((one) => one.path === path);
        if (!file) throw new Problem(404, 'missing', `${path} does not belong to this app`);
        if (!file.writes) throw new Problem(409, 'readonly', `${path} cannot be changed here`);
        if (versionOfText(file.text) !== version) throw new Problem(409, 'changed', `${path} changed in the meantime`);
        return { path, before: file.text, after: text, ...(file.repo ? { repo: file.repo, branch: file.branch } : {}) };
      });
    },
    async reveal(id: string, name: string, me: Me): Promise<{ value: string }> {
      const { source, item, app: found } = targetOf(core, { id });
      const { setup } = await askSetup<SetupAnswer>(core, source, 'read', { item }, { me });
      const variable = setup.variables?.find((one) => one.name === name);
      if (!variable) throw new Problem(404, 'missing', `${found.name} has no variable ${name}`);
      if (variable.value !== undefined && !variable.secret) return { value: variable.value };
      if (!canSetup(core, source, 'reveal')) throw new Problem(409, 'reveal', `The value of ${name} cannot be read`);
      return { value: await askSetup<string>(core, source, 'reveal', { item, name }, { me }) };
    },
  };
};
export const nameOf = (core: Core, id: string) => core.items.one<typeof app>('app', id)?.name ?? id;
