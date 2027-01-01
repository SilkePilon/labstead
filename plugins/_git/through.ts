import type { GitAuthor, GitHost, Lab, RepoServer } from '@labstead/sdk';

export type Any = Lab<any, any, any>;
export interface Place {
  path: string;
  server?: RepoServer;
  commit?(id: string): string;
}
type Files = Pick<GitHost<Any>, 'tree' | 'read' | 'commits' | 'diff' | 'commit'>;

export const OWN_BRANCH = 'labstead/';

export const authorOf = (lab: Any, given: GitAuthor | undefined): GitAuthor => ({
  name: given?.name ?? 'Labstead',
  email: lab.settings.email || given?.email || 'labstead@localhost',
});
export const emailSetting = {
  type: 'text',
  label: 'Email of the author',
  optional: true,
  what: 'Commits then belong to the account with this address',
  example: 'alex@example.com',
} as const;

export const throughGit = (
  placeOf: (lab: Any, repo: string) => Promise<Place>,
  whoOf: (lab: Any, given: GitAuthor | undefined) => GitAuthor | Promise<GitAuthor> = authorOf,
): Files => {
  const at = async (lab: Any, repo: string) => {
    const { path, server } = await placeOf(lab, repo);
    return { repo: path, ...(server ? { server } : {}) };
  };
  return {
    tree: async (lab, { repo, ...args }) => lab.repo.tree({ ...args, ...(await at(lab, repo)) }),
    read: async (lab, { repo, ...args }) => lab.repo.read({ ...args, ...(await at(lab, repo)) }),
    diff: async (lab, { repo, ...args }) => lab.repo.diff({ ...args, ...(await at(lab, repo)) }),
    async commits(lab, { repo, ...args }) {
      const place = await placeOf(lab, repo);
      const list = await lab.repo.commits({ ...args, ...(await at(lab, repo)) });
      return list.map((one) => ({ ...one, ...(place.commit ? { link: place.commit(one.id) } : {}) }));
    },
    async commit(lab, { repo, author, ...args }) {
      const place = await placeOf(lab, repo);
      const made = await lab.repo.commit({ ...args, ...(await at(lab, repo)), author: await whoOf(lab, author) });
      return 'id' in made && place.commit ? { ...made, link: place.commit(made.id) } : made;
    },
  };
};

export const renew = async (lab: Any, { path, server }: Place) => {
  await lab.repo.look({ repo: path, ...(server ? { server } : {}), fresh: true });
};

export const split = (id: string, mark: string) => {
  const place = id.lastIndexOf(mark);
  return { repo: id.slice(0, place), id: id.slice(place + 1) };
};
export const timeOf = (text: string | null | undefined) => {
  const time = text ? Date.parse(text) : Number.NaN;
  return time > 0 ? time : undefined;
};
export const kept = <T>(ms: number, read: (lab: Any) => Promise<T>) => {
  let known: { at: number; value: Promise<T> } | undefined;
  const now = (lab: Any): Promise<T> => {
    if (!known || Date.now() - known.at > ms) {
      const value = read(lab);
      known = { at: Date.now(), value };
      value.catch(() => (known = undefined));
    }
    return known.value;
  };
  return Object.assign(now, { forget: () => void (known = undefined) });
};
