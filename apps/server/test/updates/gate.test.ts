import { describe, expect, test } from 'vitest';
import { DAY, HOUR, MINUTE, SECOND } from '../../src/updates/clock.ts';
import { challengeOf } from '../../src/updates/registry/auth.ts';
import { Busy, createGate, familyOf, type GateState, paceOf, Refused } from '../../src/updates/registry/gate.ts';
import { testClock } from './tools.ts';

const answering = (answer: () => Response) => {
  const asked: number[] = [];
  const clock = testClock();
  const send = (async () => {
    asked.push(clock.time);
    return answer();
  }) as unknown as typeof fetch;
  return { asked, clock, send };
};
const fine = () => new Response('{}', { status: 200 });

describe('the pace of requests', () => {
  test('a few at once, then one every six seconds for Docker Hub', async () => {
    const { asked, clock, send } = answering(fine);
    const gate = createGate({ clock, fetch: send });
    for (let i = 0; i < 20; i++) await gate.ask('https://registry-1.docker.io/v2/');
    expect(asked.filter((time) => time === asked[0])).toHaveLength(5);
    expect(asked.at(-1)! - asked[0]!).toBe(15 * 6 * SECOND);
  });
  test('all addresses of Docker share one pace and one stop', async () => {
    expect(['auth.docker.io', 'hub.docker.com', 'registry-1.docker.io'].map(familyOf)).toEqual([
      'docker.io',
      'docker.io',
      'docker.io',
    ]);
    expect(familyOf('notdocker.io')).toBe('notdocker.io');
    const { clock, send } = answering(() => new Response('', { status: 429, headers: { 'retry-after': '120' } }));
    const gate = createGate({ clock, fetch: send });
    await expect(gate.ask('https://auth.docker.io/token')).rejects.toMatchObject({ until: clock.time + 2 * MINUTE });
    await expect(gate.ask('https://hub.docker.com/v2/')).rejects.toBeInstanceOf(Busy);
  });
  test('a daily maximum ends the day for that registry only', async () => {
    const { asked, clock, send } = answering(fine);
    const gate = createGate({ clock, fetch: send, pace: () => ({ every: 0, burst: 1e6, daily: 3 }) });
    for (let i = 0; i < 3; i++) await gate.ask('https://quay.io/v2/');
    await expect(gate.ask('https://quay.io/v2/')).rejects.toBeInstanceOf(Busy);
    await gate.ask('https://ghcr.io/v2/');
    clock.time += DAY;
    await gate.ask('https://quay.io/v2/');
    expect(asked).toHaveLength(5);
    expect(paceOf('docker.io').daily).toBeLessThanOrEqual(600);
  });
});

describe('a registry that says stop', () => {
  test('waits longer after every refusal', async () => {
    const { clock, send } = answering(() => new Response('', { status: 429 }));
    const gate = createGate({ clock, fetch: send });
    const waits: number[] = [];
    for (let i = 0; i < 4; i++) {
      const fault = (await gate.ask('https://quay.io/v2/').catch((error) => error)) as Busy;
      waits.push((fault.until - clock.time) / MINUTE);
      clock.time = fault.until;
    }
    expect(waits).toEqual([1, 2, 4, 8]);
  });
  test('a block by Docker lasts hours and survives a restart', async () => {
    const { asked, clock, send } = answering(
      () => new Response('{"errors":[{"code":"DENIED","message":"Request blocked."}]}', { status: 403 }),
    );
    let kept: GateState | undefined;
    const keep = { load: () => kept, save: (state: GateState) => void (kept = structuredClone(state)) };
    await expect(createGate({ clock, fetch: send, keep }).ask('https://auth.docker.io/token')).rejects.toBeInstanceOf(
      Busy,
    );
    clock.time += HOUR;
    await expect(
      createGate({ clock, fetch: send, keep }).ask('https://registry-1.docker.io/v2/'),
    ).rejects.toBeInstanceOf(Busy);
    expect(asked).toHaveLength(1);
  });
  test('GitHub: stops until the hour is over', async () => {
    const { clock, send } = answering(
      () =>
        new Response('', {
          status: 403,
          headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String((clock.time + 40 * MINUTE) / 1000) },
        }),
    );
    const gate = createGate({ clock, fetch: send });
    await expect(gate.ask('https://api.github.com/repos/a/b')).rejects.toMatchObject({
      until: clock.time + 40 * MINUTE,
    });
  });
  test('no access elsewhere is no stop', async () => {
    const { clock, send } = answering(() => new Response('', { status: 403 }));
    await expect(createGate({ clock, fetch: send }).ask('https://ghcr.io/v2/')).rejects.toBeInstanceOf(Refused);
  });
  test('counts the pulls that are left, not the limit per minute', async () => {
    const headers = ['43;w=3600', '1499;w=60'];
    const { clock, send } = answering(() => new Response('', { headers: { 'ratelimit-remaining': headers.shift()! } }));
    const gate = createGate({ clock, fetch: send });
    await gate.ask('https://registry-1.docker.io/v2/');
    await gate.ask('https://registry-1.docker.io/v2/');
    expect(gate.left('registry-1.docker.io')).toBe(43);
  });
  test('an answer that is too large is refused', async () => {
    const { clock, send } = answering(() => new Response('x'.repeat(2000)));
    await expect(createGate({ clock, fetch: send }).ask('https://quay.io/', { most: 1000 })).rejects.toThrow(
      'larger than 1000 bytes',
    );
  });
});

test.each([
  [
    'Bearer realm="https://ghcr.io/token",service="ghcr.io",scope="repository:a/b:pull"',
    { scheme: 'bearer', realm: 'https://ghcr.io/token', service: 'ghcr.io', scope: 'repository:a/b:pull' },
  ],
  ['Basic realm="home"', { scheme: 'basic', realm: 'home' }],
  [null, { scheme: '' }],
])('reads the question for a login %j', (header, expected) => expect(challengeOf(header)).toMatchObject(expected));
