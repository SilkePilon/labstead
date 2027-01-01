import { type Answers, fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:9091' };
const recorded = await fixture(new URL('fixtures/v4.json', import.meta.url));
const METRICS = 'GET http://service.example:9959/metrics';
const answersWith = (answers: Answers = {}) => {
  const { [METRICS]: metrics, ...rest } = recorded;
  return { ...rest, 'GET http://192.0.2.10:9959/metrics': metrics, ...answers };
};
const open = (answers: Answers = {}) => openPlugin(folder, { answers: answersWith(answers), fields });
const container = { kind: 'part', id: 'auth', name: 'auth', image: 'ghcr.io/authelia/authelia:4.39', state: 'running' };
const openInside = (out: string) =>
  openPlugin(folder, {
    answers: answersWith({ 'GET http://192.0.2.10:9959/metrics': reply(404) }),
    fields,
    seen: { part: [{ ...container, from: [] }], machine: [] },
    run: () => ({ code: 0, out, err: '' }),
  } as Parameters<typeof openPlugin>[1]);

const rules = `access_control:
  default_policy: deny
  rules:
    - domain: public.home.example
      policy: bypass
    - domain: [notes.home.example, Files.home.example]
      policy: one_factor
    - domain: photos.home.example
      resources: ['^/api/.*$']
      policy: bypass
    - domain: photos.home.example
      policy: two_factor
    - domain: secret.home.example
      policy: deny
    - domain: '*.home.example'
      policy: two_factor
`;

test('shows sign-ins and failures from the metrics', async () => {
  await using plugin = await open();
  await plugin.test();
  expect((await plugin.collect('status')).signIn).toMatchObject([{ state: 'running', signIns: 1, failures: 1 }]);
});

test('works without metrics and without a container', async () => {
  await using plugin = await open({ 'GET http://192.0.2.10:9959/metrics': reply(404) });
  const { signIn } = await plugin.collect();
  expect(signIn).toMatchObject([{ state: 'running' }]);
  expect(signIn![0].signIns).toBeUndefined();
});

test('starts at zero when metrics are on and nobody signed in', async () => {
  await using plugin = await open({ 'GET http://192.0.2.10:9959/metrics': 'authelia_request{code="200"} 4\n' });
  expect((await plugin.collect('status')).signIn).toMatchObject([{ signIns: 0, failures: 0 }]);
});

test('reads version, metrics and rules inside the container', async () => {
  const metrics = 'authelia_authn{banned="false",success="true"} 12\nauthelia_authn{banned="true",success="false"} 3\n';
  await using plugin = await openInside(`authelia version v4.39.28\n=====\n${metrics}=====\n${rules}`);
  expect(await plugin.test()).toMatchObject({ version: '4.39.28' });
  expect((await plugin.collect()).signIn).toMatchObject([{ signIns: 12, failures: 3, version: '4.39.28', apps: 3 }]);
  const { route } = (await plugin.call('collect.rules.run')) as { route: { host: string; protection: string }[] };
  expect(Object.fromEntries(route.map(({ host, protection }) => [host, protection]))).toEqual({
    'public.home.example': 'none',
    'notes.home.example': 'password',
    'files.home.example': 'password',
    'photos.home.example': 'twoFactor',
  });
});

test('says when something else answers, and when nothing does', async () => {
  await using plugin = await open({ 'GET /': '<html>Hello</html>' });
  await expect(plugin.test()).rejects.toThrow('There is no Authelia at this address');
  plugin.break('refused');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'refused' });
});
