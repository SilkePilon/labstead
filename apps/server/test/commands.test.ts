import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PASSWORD, startTest, type TestServer } from './kit/server.ts';

const main = join(import.meta.dirname, '../src/main.ts');
const run = (args: string[], env: Record<string, string>) =>
  promisify(execFile)(process.execPath, [main, ...args], {
    env: { PATH: process.env.PATH!, ...env },
    timeout: 20_000,
  }).then(
    ({ stdout }) => ({ code: 0, text: stdout }),
    ({ code, stderr }) => ({ code, text: String(stderr) }),
  );

describe('commands', () => {
  let server: TestServer;
  let env: Record<string, string>;
  beforeAll(async () => {
    server = await startTest();
    env = { LABSTEAD_DATA: server.config.data, LABSTEAD_PORT: String(server.port), LABSTEAD_HOST: '127.0.0.1' };
  });
  afterAll(() => server.clean());

  it('lets the owner back in while the server runs', async () => {
    expect(await run(['reset-login'], env)).toMatchObject({ code: 1, text: expect.stringContaining('no owner yet') });
    const owner = await server.owner();
    const { code, text } = await run(['reset-login'], env);
    expect(code).toBe(0);
    const ticket = /code for Alex: (\S+)/.exec(text)![1]!;
    expect(text).toContain(`http://localhost:${server.port}/#enter/${ticket}`);
    const visitor = server.visitor();
    expect(await visitor.call('login.ticket', { ticket })).toMatchObject({ name: 'Alex', reason: 'return' });
    await visitor.call('login.password', { ticket, password: 'a brand new password' });
    expect(await visitor.boot()).toMatchObject({ me: { level: 'owner' } });
    expect(await owner.boot()).toMatchObject({ state: 'login' });
    await expect(server.visitor().call('login.enter', { name: 'Alex', password: PASSWORD })).rejects.toThrow(
      'not correct',
    );
  });
  it('explains what went wrong in one line', async () => {
    const answers = await Promise.all([
      run(['reset-login', 'Nobody'], env),
      run(['dance'], env),
      run([], { ...env, LABSTEAD_LOG: 'loud' }),
      run(['health'], { ...env, LABSTEAD_PORT: '1' }),
    ]);
    expect(answers.map(({ text }) => text.split('\n')[0])).toEqual([
      'There is no account called Nobody. Accounts: Alex',
      'The command dance does not exist.',
      'The settings in the environment are not correct.',
      expect.stringContaining('No answer from the server'),
    ]);
    for (const { code, text } of answers) expect([code, /\n\s+at /.test(text)]).toEqual([1, false]);
  });
  it('tells if the server is healthy, and its version', async () => {
    const [health, version] = await Promise.all([run(['health'], env), run(['version'], env)]);
    expect(health).toEqual({ code: 0, text: 'Healthy\n' });
    expect(version.text.trim()).toBe(JSON.parse(readFileSync(join(main, '../../package.json'), 'utf8')).version);
  });
});
