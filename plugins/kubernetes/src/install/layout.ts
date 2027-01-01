import type { AnyLab } from '../api/client.ts';
import { join, Repo } from '../gitops/repo.ts';
import { type Origin, originOf } from '../gitops/source.ts';
import { type Grouped, gitopsOf } from '../read/groups.ts';

export interface Layout {
  repo: Repo;
  folder(id: string): string;
  entry?: { path(id: string): string; text: string; kind: string; name: string; oldPath: string };
  list?: { path: string; text: string; entry(id: string): string };
  kustomized: boolean;
  by: string;
}

const last = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const parent = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));

async function layoutOf(lab: AnyLab, origin: Origin): Promise<Layout | undefined> {
  const [place] = origin.git;
  const { definedBy, gitops } = origin;
  if (!place || origin.chart) return undefined;
  if (definedBy?.git[0] && last(place.path) === gitops.name) {
    const from = definedBy.git[0];
    const repo = new Repo(lab, from.repo, from.branch);
    const kind = origin.thing.kind ?? gitops.type;
    const doc = await repo.find(
      from.path,
      [gitops.name],
      ({ thing }) => thing.kind === kind && thing.metadata?.name === gitops.name,
    );
    const alone = doc && (await repo.docs(doc.path)).length === 1;
    if (doc && alone && place.repo === from.repo) {
      const kustomized = (await repo.kustomization(place.path)) !== undefined;
      const beside = await repo.kustomization(parent(doc.path));
      const listed = (beside?.value?.resources ?? []).includes(last(doc.path));
      const nameIn = (id: string) => last(doc.path).replace(gitops.name, id);
      return {
        repo,
        folder: (id) => join(parent(place.path), id),
        entry: {
          path: (id) => join(parent(doc.path), nameIn(id)),
          text: doc.text,
          kind,
          name: gitops.name,
          oldPath: place.path,
        },
        ...(beside && listed ? { list: { path: beside.path, text: await repo.text(beside.path), entry: nameIn } } : {}),
        kustomized,
        by: gitops.by,
      };
    }
  }
  const repo = new Repo(lab, place.repo, place.branch);
  const top = await repo.kustomization(place.path);
  const folders = ((top?.value?.resources ?? []) as string[]).filter(
    (one) => !/\.ya?ml$/.test(one) && !/^(https?:|\.\.)/.test(one),
  );
  if (top && folders.length >= 2) {
    const prefix = parent(folders[0]!.replace(/^\.\/|\/$/g, ''));
    const entry = (id: string) => `${folders[0]!.startsWith('./') ? './' : ''}${prefix ? `${prefix}/` : ''}${id}`;
    return {
      repo,
      folder: (id) => join(place.path, entry(id)),
      list: { path: top.path, text: await repo.text(top.path), entry },
      kustomized: true,
      by: gitops.by,
    };
  }
  return undefined;
}

export async function findLayout(lab: AnyLab, grouped: Grouped): Promise<Layout | undefined> {
  const tried = new Set<string>();
  for (const unit of grouped.units.filter((one) => !grouped.byUnit.get(one.key)?.system)) {
    const gitops = gitopsOf(unit);
    const key = gitops && `${gitops.type}/${gitops.space}/${gitops.name}`;
    if (!key || tried.has(key) || tried.size >= 6) continue;
    tried.add(key);
    const origin = await originOf(lab, gitops).catch(() => undefined);
    const layout = origin && (await layoutOf(lab, origin).catch(() => undefined));
    if (layout) return layout;
  }
  return undefined;
}

export const usesGitops = (grouped: Grouped): boolean =>
  grouped.units.some((unit) => gitopsOf(unit) !== undefined && !grouped.byUnit.get(unit.key)?.system);
