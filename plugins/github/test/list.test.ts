import { afterAll, expect } from 'vitest';
import { forgeWorld } from '../../_git/test/forge-world.ts';
import { gitList } from '../../_git/test/list.ts';
import { closeBuilder } from '../../_git/test/seed.ts';
import { RepoGitHub } from './forge.ts';

const github = new RepoGitHub();
afterAll(closeBuilder);
afterAll(() => expect(github.problems).toEqual([]));

gitList('GitHub', {
  pulls: true,
  open: forgeWorld(github, {
    ...{ plugin: 'github', repo: 'alex/home', empty: 'alex/empty' },
    fields: (address, token) => ({ address, token }),
    addresses: (url) => [`${url}/alex/home.git`, `${url}/alex/home`, 'ssh://git@127.0.0.1/alex/home.git'],
    unknown: (url) => `${url}/alex/none.git`,
  }),
});
