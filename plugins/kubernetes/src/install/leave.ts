import { type Change, HostError } from '@labstead/sdk';
import type { AnyLab } from '../api/client.ts';
import type { Raw } from '../api/objects.ts';
import { groupFor, type Target } from '../target.ts';
import { findLayout } from './layout.ts';

const KEPT = new Set(['Namespace', 'PersistentVolumeClaim']);

const withoutWork = async (lab: AnyLab, text: string): Promise<string> => {
  const pieces = text.split(/^---\s*$/m);
  const kinds = await Promise.all(
    pieces.map(async (piece) => (await lab.yaml.parse<Raw>(piece).catch(() => undefined))?.kind),
  );
  const kept = pieces.filter((_, index) => KEPT.has(kinds[index] as string)).map((piece) => piece.trim());
  return kept.length > 0 ? `${kept.join('\n---\n')}\n` : '';
};

export async function planRemove(
  lab: AnyLab,
  { item, data: all }: { item: Target; data: boolean },
): Promise<{ files: Change[]; warnings: string[] }> {
  const { group, grouped } = await groupFor(lab, item);
  const layout = group.gitops && (await findLayout(lab, grouped));
  if (!layout)
    throw new HostError('input', `The files of ${item.name} were not found in the repository. Remove them there`);
  const { repo, entry, list } = layout;
  const common = { repo: repo.url, ...(repo.ref ? { branch: repo.ref } : {}) };
  const folder = layout.folder(group.space);
  const paths = (await repo.tree(folder).catch(() => [])).map(({ path }) => path);
  if (paths.length === 0)
    throw new HostError('input', `The files of ${item.name} are not in ${folder}. Remove them in the repository`);
  const texts = await Promise.all(paths.map((path) => repo.text(path)));
  const data = all || !texts.some((text) => /^kind:\s*PersistentVolumeClaim\s*$/m.test(text));
  const files: Change[] = [];
  const left: string[] = [];
  for (const path of paths) {
    const before = await repo.text(path);
    const name = path.slice(path.lastIndexOf('/') + 1);
    if (/^kustomization\.ya?ml$/.test(name)) continue;
    const after = data || !/\.ya?ml$/.test(name) ? '' : await withoutWork(lab, before);
    if (after) left.push(name);
    if (after !== before) files.push({ path, before, after, ...common });
  }
  const index = paths.find((path) => /\/kustomization\.ya?ml$/.test(path));
  if (index) {
    const before = await repo.text(index);
    const after = data ? '' : await lab.yaml.edit(before, [{ path: ['resources'], value: left }]);
    if (after !== before) files.push({ path: index, before, after, ...common });
  }
  if (!data) return { files, warnings: [`The volumes of ${item.name} stay in ${folder}`] };
  if (entry) {
    const path = entry.path(group.space);
    const before = await repo.text(path).catch(() => '');
    if (before) files.push({ path, before, after: '', ...common });
  }
  if (list) {
    const { resources = [] } = await lab.yaml.parse<Raw>(list.text);
    const line = list.entry(group.space);
    const rest = (resources as string[]).filter((one) => one !== line);
    if (rest.length < resources.length)
      files.push({
        path: list.path,
        before: list.text,
        after: await lab.yaml.edit(list.text, [{ path: ['resources'], value: rest }]),
        ...common,
      });
  }
  return { files, warnings: [] };
}
