import type { GitCommit, GitFile, GitPull, GitRepo, GitWrite, GitWritten, Setup } from '@labstead/sdk';
import { pace } from './flow.ts';
import { changes, commitId, pullRequests } from './git.ts';
import { seedOf } from './noise.ts';
import { marksOf, savedText } from './settings.ts';
import { DAY, SECOND } from './time.ts';
import { fileOf } from './versions.ts';
import type { DemoLab, World } from './world.ts';

const GIT = 'https://git.example.com';
interface Planned {
  app: string;
  change: Partial<Setup>;
}
interface Branch {
  message: string;
  files: { path: string; text: string | null }[];
}

const planKey = (path: string, text: string) => `plan:${seedOf(`${path}\n${text}`).toString(36)}`;
export const rememberPlan = (
  lab: DemoLab,
  world: World,
  app: string,
  change: Partial<Setup>,
  files: { path: string; after: string }[],
) =>
  Promise.all(
    files.map(({ path, after }) =>
      world.store.set(lab, planKey(path, after), { app, change: JSON.parse(JSON.stringify(change)) }),
    ),
  );

const filesOf = (world: World, repo: string): Record<string, () => string> => {
  const name = repo.split('/')[1] ?? repo;
  const own = { 'README.md': () => `# ${name}\n\nPart of the demo.\n` };
  if (repo !== world.home.repo) return { ...own, 'src/index.ts': () => `export const name = '${name}';\n` };
  const place = world.isCluster ? (path: string) => path : (path: string) => path.slice(world.home.folder.length + 1);
  return {
    ...own,
    ...Object.fromEntries(world.apps.map((spec) => [place(fileOf(world, spec)), () => savedText(world, spec)])),
  };
};
const branchOf = (world: World, repo: string, ref: string | undefined) =>
  ref === undefined || ref === 'main' ? undefined : world.store.get<Branch>(`branch:${repo}:${ref}`)?.value;
const known = (world: World, repo: string) => {
  if (!world.home.repos.some(({ id }) => id === repo)) throw new Error(`There is no repository ${repo}`);
};

export async function applyFiles(
  lab: DemoLab,
  world: World,
  repo: string,
  { message, files }: Branch,
): Promise<string> {
  const id = `${seedOf(message).toString(36)}-${Date.now()}`;
  const touched: string[] = [];
  for (const { path, text } of files) {
    const plan = text === null ? undefined : world.store.get<Planned>(planKey(path, text))?.value;
    const app = plan?.app ?? world.apps.find((spec) => fileOf(world, spec).endsWith(path))?.id;
    if (plan)
      for (const [key, value] of marksOf(world.app(plan.app), plan.change))
        await world.store.set(lab, key, JSON.parse(JSON.stringify(value)));
    else if (app && text !== null) await world.store.set(lab, `file:${fileOf(world, world.app(app))}`, text);
    if (app) touched.push(app);
  }
  const [first = ''] = touched;
  await world.store.set(lab, `change:${id}`, { name: message.split('\n')[0]!, app: first, type: 'settings' });
  for (const app of repo === world.home.repo && world.isCluster ? touched : [])
    await world.store.set(lab, `sync:${app}`, (3 * SECOND) / pace(lab));
  lab.refresh('live');
  lab.refresh('git');
  return commitId(id);
}

export const findRepo = (world: World, address: string): GitRepo | null => {
  const found = world.home.repos.find(({ id }) => address.replace(/\.git$/, '').endsWith(`/${id}`) || address === id);
  return found
    ? {
        repo: found.id,
        branch: 'main',
        link: `${GIT}/${found.id}`,
        writes: true,
        sure: address.includes('git.example.com'),
      }
    : null;
};
export const tree = (world: World, repo: string, path = ''): GitFile[] => {
  known(world, repo);
  return Object.entries(filesOf(world, repo))
    .filter(([name]) => name.startsWith(path))
    .map(([name, text]) => ({ path: name, size: text().length, id: commitId(text()) }));
};
export const readRepo = (world: World, repo: string, path: string, ref?: string): string => {
  known(world, repo);
  const changed = branchOf(world, repo, ref)?.files.find((file) => file.path === path);
  if (changed?.text) return changed.text;
  const file = filesOf(world, repo)[path];
  if (!file) throw new Error(`There is no file ${path} in ${repo}`);
  return file();
};
export const commits = (
  world: World,
  {
    repo,
    path,
    since = world.time - 90 * DAY,
    limit = 50,
  }: { repo: string; path?: string; since?: number; limit?: number },
): GitCommit[] => {
  known(world, repo);
  const list = changes(world)
    .filter(
      ({ at, app }) =>
        at >= since &&
        (!path ||
          (app !== undefined &&
            world.apps.some((spec) => spec.id === app) &&
            fileOf(world, world.app(app)).endsWith(path))),
    )
    .slice(0, limit);
  return list.map(({ id, name, at, author, automatic }) => ({
    id: commitId(id),
    time: at,
    title: name,
    author,
    automatic,
    link: `${GIT}/${repo}/commit/${commitId(id)}`,
  }));
};
export const diffOf = (world: World, commit: string): string => {
  const found = changes(world).find(({ id }) => commitId(id).startsWith(commit) || commit.startsWith(commitId(id)));
  if (!found?.app || found.before === undefined) return '';
  const path = fileOf(world, world.app(found.app));
  return [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    '@@ -3,1 +3,1 @@',
    `-    image: ${found.app}:${found.before}`,
    `+    image: ${found.app}:${found.after}`,
    '',
  ].join('\n');
};

export async function commit(
  lab: DemoLab,
  world: World,
  { repo, branch, message, files }: { repo: string; branch: string; message: string; files: GitWrite[] },
): Promise<GitWritten> {
  known(world, repo);
  const now = filesOf(world, repo);
  const changed = files.some(({ path, before }) => before !== undefined && before !== null && now[path]?.() !== before);
  if (changed) return { refused: 'changed' };
  const content: Branch = { message, files: files.map(({ path, text }) => ({ path, text })) };
  if (branch === 'main') {
    const id = await applyFiles(lab, world, repo, content);
    return { id, link: `${GIT}/${repo}/commit/${id}` };
  }
  await world.store.set(lab, `branch:${repo}:${branch}`, JSON.parse(JSON.stringify(content)));
  const id = commitId(`${branch}${message}`);
  return { id, link: `${GIT}/${repo}/commit/${id}` };
}
export async function propose(
  lab: DemoLab,
  world: World,
  { repo, branch, into, title }: { repo: string; branch: string; into: string; title: string },
) {
  const id = String(300 + world.store.list('pull:').length);
  await world.store.set(lab, `pull:${repo}#${id}`, { name: title, repo, branch, into });
  lab.refresh('git');
  return { id, link: `${GIT}/${repo}/pulls/${id}` };
}
export const pull = (world: World, repo: string, id: string): GitPull => {
  const found = pullRequests(world).find((one) => one.id === `${repo}#${id}`);
  if (!found) throw new Error(`There is no pull request ${id} in ${repo}`);
  const state = found.state === 'pending' ? 'open' : found.state === 'approved' ? 'merged' : 'closed';
  const branch = found.branch ?? 'main';
  return {
    id,
    title: found.name,
    link: `${GIT}/${repo}/pulls/${id}`,
    state,
    branch,
    into: found.into ?? 'main',
    commit: commitId(`${branch}${found.name}`),
    checks: found.checks,
    merges: found.checks === 'failed' ? 'blocked' : 'yes',
    why: found.checks === 'failed' ? 'A check failed' : undefined,
  };
};
export async function merge(lab: DemoLab, world: World, repo: string, id: string): Promise<{ commit: string }> {
  const { state, branch, title, merges } = pull(world, repo, id);
  if (state !== 'open') throw new Error('The pull request is already closed');
  if (merges === 'blocked') throw new Error('A check failed');
  await world.store.set(lab, `decided:${repo}#${id}`, 'approved');
  const content = world.store.get<Branch>(`branch:${repo}:${branch}`)?.value ?? { message: title, files: [] };
  return { commit: await applyFiles(lab, world, repo, { ...content, message: title }) };
}
export async function closePull(lab: DemoLab, world: World, repo: string, id: string): Promise<void> {
  pull(world, repo, id);
  await world.store.set(lab, `decided:${repo}#${id}`, 'declined');
  lab.refresh('git');
}
