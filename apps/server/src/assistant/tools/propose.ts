import type { Change } from '@labstead/sdk';
import { parseAmount } from '@labstead/sdk/recipe';
import { z } from 'zod';
import type { ChangeOrder } from '../../core.ts';
import { messageOf } from '../../problem.ts';
import { perform } from './perform.ts';
import { needItem } from './read.ts';
import { clip, fit, many, oneLine, redact, replaceOnce } from './text.ts';
import { type Hand, Refusal, skill } from './types.ts';

interface Managed {
  repo?: string;
  repoPath?: string;
  image?: string;
  gitops?: string;
}
const NEAR = 3;
export const around = ({ path, before, after }: Change): Change => {
  const old = before.split('\n');
  const next = after.split('\n');
  let head = 0;
  while (head < old.length && head < next.length && old[head] === next[head]) head++;
  let tail = 0;
  while (tail < old.length - head && tail < next.length - head && old.at(-1 - tail) === next.at(-1 - tail)) tail++;
  const from = Math.max(0, head - NEAR);
  const cut = (lines: string[]) => lines.slice(from, Math.min(lines.length, lines.length - tail + NEAR)).join('\n');
  return { path, before: clip(redact(cut(old)), 8000), after: clip(redact(cut(next)), 8000) };
};
const placeOf = async (hand: Hand, id: string) => {
  const app = needItem(hand.sight, 'app', id);
  const own = app as unknown as Managed;
  const gitops = own.gitops ? hand.sight.pick('gitops', own.gitops) : undefined;
  const source = gitops as unknown as { repo?: string; path?: string; branch?: string } | undefined;
  const address = own.repo ?? source?.repo;
  if (!address) throw new Refusal(`${app.name} has no files in a git repository that is connected here`);
  const repo = await hand.core.repos.find(address);
  if (!repo) throw new Refusal(`No connected git service can read the repository of ${app.name}`);
  return { app, address, folder: own.repoPath ?? source?.path ?? '', branch: source?.branch };
};
const safePath = (path: string) => {
  const clean = path.replace(/^\.?\/+/, '');
  if (clean.split('/').includes('..')) throw new Refusal('The path has to stay inside the repository');
  return clean;
};
const inside = (path: string, folder: string) => {
  const base = folder.replace(/^\.?\/+|\/+$/g, '');
  const home = /\.[a-z]+$/i.test(base) ? base.split('/').slice(0, -1).join('/') : base;
  return !home || path === home || path.startsWith(`${home}/`);
};

export const readFiles = skill({
  name: 'read_files',
  title: 'Read files of an app',
  what: 'Reads the files that define an app in its git repository. Without path it lists the files of the app, with path it returns one file. Values that look like secrets are hidden.',
  input: z.object({ app: z.string().max(300), path: z.string().max(400).optional() }),
  offered: ({ core, sight }) => core.plugins.providers('git').length > 0 && Boolean(sight.kindOf('app')),
  step: ({ path }) => ({
    icon: 'file',
    busy: 'Reading files…',
    done: path ? `Read ${oneLine(path.split('/').at(-1) ?? path, 40)}` : 'Read the list of files',
  }),
  async run({ app, path }, hand) {
    const { address, folder, branch } = await placeOf(hand, app);
    const options = branch ? { ref: branch } : {};
    try {
      if (!path) {
        const files = (await hand.core.repos.tree(address, options)).filter((file) => inside(file.path, folder));
        const { text, cut } = fit(files.map((file) => `${file.path} (${file.size} bytes)`));
        return { text: `${many(files.length, 'file')}\n${text}${cut ? `\n${many(cut, 'file')} not shown` : ''}` };
      }
      const file = safePath(path);
      if (!inside(file, folder)) throw new Refusal(`${file} does not belong to this app`);
      const text = await hand.core.repos.read(address, file, branch);
      return { text: clip(redact(text), 9000), foreign: true };
    } catch (error) {
      if (error instanceof Refusal) throw error;
      throw new Refusal(`The files could not be read: ${oneLine(messageOf(error), 200)}`);
    }
  },
});

export const changeApp = skill({
  name: 'change_app',
  title: 'Change an app',
  what: 'Changes settings of an app or its files: version, memory limit, CPU limit, copies, restart rule, chart version, or exact text in one of its files. The difference is shown to the user. Depending on the home it becomes a pull request, a commit or a direct change, and waits for approval when that is needed. Give only what has to change.',
  input: z.object({
    app: z.string().max(300).describe('Id or exact name'),
    title: z.string().min(3).max(90).describe('What changes, such as "Raise the memory limit of Immich"'),
    why: z.string().min(3).max(600).describe('The reason in one or two sentences'),
    version: z.string().max(128).optional().describe('New image tag'),
    chart: z.string().max(60).optional().describe('New chart version'),
    memory: z.string().max(20).optional().describe('New memory limit, such as "3 GiB"'),
    cpu: z.number().positive().max(1024).optional().describe('New CPU limit in cores'),
    copies: z.number().int().min(0).max(50).optional(),
    restart: z.enum(['always', 'failure', 'never']).optional(),
    files: z
      .array(z.object({ path: z.string().max(400), find: z.string().min(1).max(4000), replace: z.string().max(4000) }))
      .max(6)
      .optional()
      .describe('Exact text to replace in files that read_files returned. The text has to occur once'),
  }),
  writes: true,
  offered: ({ sight, core, acts, from }) => {
    const any = sight.me.apps?.[0];
    const own = from === 'chat' && core.access.rule(acts.me, 'change', acts.me.apps?.[0]) === 'allow';
    const rules = [sight.may('change', any), sight.may('propose', any)];
    return Boolean(sight.kindOf('app')) && (own || rules.some((rule) => rule !== 'block'));
  },
  step: () => ({ icon: 'fileedit', busy: 'Preparing the change…', done: 'Prepared the change' }),
  async run({ app: id, title, why, files, ...wanted }, hand) {
    const { core, sight, who } = hand;
    const app = needItem(sight, 'app', id);
    const order: ChangeOrder = { title: oneLine(title, 90), type: 'settings', text: clip(redact(why), 600) };
    const change: NonNullable<ChangeOrder['edits']>[number]['change'] = {};
    if (wanted.version) {
      const image = (app as unknown as Managed).image;
      if (!image) throw new Refusal(`The image of ${app.name} is not known`);
      if (!/^[\w][\w.-]*$/.test(wanted.version))
        throw new Refusal(`"${oneLine(wanted.version, 40)}" is not an image tag`);
      change.image = `${image}:${wanted.version}`;
      order.type = 'update';
    }
    if (wanted.memory) {
      const memory = parseAmount(wanted.memory, { type: 'bytes' });
      if (!memory || memory.value < 4 * 1024 ** 2) throw new Refusal('Write the memory limit as "512 MiB" or "3 GiB"');
      change.memory = Math.round(memory.value);
    }
    if (wanted.cpu) change.cpu = wanted.cpu;
    if (wanted.copies !== undefined) change.replicas = wanted.copies;
    if (wanted.restart) change.restart = wanted.restart;
    if (wanted.chart) change.chart = wanted.chart;
    const settings = Object.keys(change).length > 0;
    if (settings && files?.length) throw new Refusal('Change settings or files, not both at once');
    if (settings) order.edits = [{ id: app.id, change }];
    else if (files?.length) order.files = await editsOf(hand, app.id, files);
    else throw new Refusal('Say what has to change: version, chart, memory, cpu, copies, restart or files');

    let plan: Awaited<ReturnType<typeof core.changes.plan>>;
    try {
      plan = await core.changes.plan(order, who.me);
    } catch (error) {
      throw new Refusal(`This change is not possible: ${oneLine(redact(messageOf(error)), 400)}`);
    }
    if (!plan.files.length) return { text: 'Nothing would change, the app already has these settings.' };
    for (const file of plan.files.slice(0, 4)) hand.show({ type: 'diff', ...around(file) });
    const permission = plan.way === 'pull' ? 'propose' : 'change';
    const ready = { ...order, way: plan.way };
    const told = await perform(hand, {
      label: order.title,
      permission,
      rule: sight.may(permission, app.id),
      action: 'change',
      app: app.id,
      item: app,
      on: { kind: 'app', id: app.id, name: app.name },
      start: (approval) =>
        approval
          ? core.tasks.start({
              what: order.title,
              kind: 'change',
              by: who.me,
              on: { kind: 'app', id: app.id, name: app.name },
              action: 'change',
              approval: true,
              permission,
              run: ({ id: task, signal, step }) => core.changes.run(ready, { me: who.me, task, signal, step }),
            })
          : core.changes.start(ready, who.me),
    });
    const facts = [
      `Files: ${plan.files.map((file) => file.path).join(', ')}.`,
      plan.way === 'pull' && 'It is a pull request, so nothing changes before a person merges it.',
      plan.restarts &&
        `The app restarts${plan.down ? `, about ${Math.round(plan.down / 1000)} seconds of downtime` : ''}.`,
    ];
    return { ...told, text: [told.text, ...facts].filter(Boolean).join(' ') };
  },
});

async function editsOf(hand: Hand, id: string, files: { path: string; find: string; replace: string }[]) {
  const { address, folder, branch } = await placeOf(hand, id);
  const texts = new Map<string, { before: string; after: string }>();
  for (const { path, find, replace } of files) {
    const file = safePath(path);
    if (!inside(file, folder)) throw new Refusal(`${file} does not belong to this app`);
    if (!texts.has(file)) {
      const before = await hand.core.repos.read(address, file, branch).catch((error) => {
        throw new Refusal(`${file} could not be read: ${oneLine(messageOf(error), 200)}`);
      });
      texts.set(file, { before, after: before });
    }
    const now = texts.get(file)!;
    const next = replaceOnce(now.after, find, replace);
    if ('count' in next)
      throw new Refusal(`The text to replace occurs ${next.count} times in ${file}, it has to occur once`);
    now.after = next.text;
  }
  return [...texts].map(([path, text]) => ({ path, ...text, repo: address, ...(branch ? { branch } : {}) }));
}
