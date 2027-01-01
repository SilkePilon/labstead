import type { AnyLab } from '../api/client.ts';
import type { Piece } from './link.ts';
import { findManifest, Repo } from './repo.ts';
import type { GitPlace } from './source.ts';

interface Known {
  revision: string;
  path: string | undefined;
}
const AT_ONCE = 15;

export class FileFinder {
  #known = new Map<string, Known>();

  get(key: string): string | undefined {
    return this.#known.get(key)?.path;
  }

  async look(lab: AnyLab, wanted: { key: string; revision: string; place: GitPlace; piece: Piece }[]): Promise<void> {
    const repos = new Map<string, Repo>();
    const fresh = wanted.filter(({ key, revision }) => this.#known.get(key)?.revision !== revision).slice(0, AT_ONCE);
    for (const { key, revision, place, piece } of fresh) {
      const id = `${place.repo} ${place.branch}`;
      const repo = repos.get(id) ?? new Repo(lab, place.repo, place.branch);
      repos.set(id, repo);
      try {
        const found = await findManifest(repo, place.path, piece, [piece.name]);
        this.#known.set(key, { revision, path: found?.doc.path });
      } catch {
        return;
      }
    }
  }
}
