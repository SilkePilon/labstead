import { expect, test } from 'vitest';
import { inspectAll } from '../src/collect/inspect.ts';

const seen = (Id: string) => ({ Id, State: 'running', Status: 'Up 2 minutes', Names: [`/${Id}`] }) as never;

test('two looks at the same time do not erase what the other one read', async () => {
  const waiting: { Id: string; answer: () => void }[] = [];
  const answer = (id: string) => {
    for (const one of waiting.filter(({ Id }) => Id === id)) one.answer();
  };
  const lab = {
    get: (path: string) =>
      new Promise((done) => {
        const Id = path.split('/')[2]!;
        const State = { StartedAt: new Date(Date.now() - 120_000).toISOString() };
        const Mounts = [{ Type: 'bind', Source: `/srv/${Id}`, Destination: '/data' }];
        const details = { Id, State, Config: {}, HostConfig: {}, Mounts, NetworkSettings: {} };
        waiting.push({ Id, answer: () => done(details) });
      }),
  } as never;
  const wide = inspectAll(lab, [seen('old'), seen('new')]);
  await expect.poll(() => waiting.length).toBe(2);
  answer('new');
  await new Promise((done) => setTimeout(done, 5));
  const narrow = inspectAll(lab, [seen('old')]);
  await expect.poll(() => waiting.length).toBe(3);
  answer('old');
  expect((await wide).get('new')?.Mounts).toHaveLength(1);
  expect([...(await narrow).keys()]).toEqual(['old']);
});
