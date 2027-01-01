import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';
import type { Issue, Me } from '@labstead/protocol';
import type { Message } from '@labstead/sdk';
import { describe, expect, it } from 'vitest';
import { migrations } from '../../src/alerts/book.ts';
import { createPush } from '../../src/alerts/push.ts';
import type { Who } from '../../src/core.ts';
import { fakeCore } from '../fake-core.ts';

const browser = () => {
  const pair = createECDH('prime256v1');
  const auth = randomBytes(16);
  const p256dh = pair.generateKeys();
  return {
    keys: { p256dh: p256dh.toString('base64url'), auth: auth.toString('base64url') },
    read(body: Uint8Array): Message {
      const data = Buffer.from(body);
      const theirs = data.subarray(21, 86);
      const info = Buffer.concat([Buffer.from('WebPush: info\0'), p256dh, theirs]);
      const seed = Buffer.from(hkdfSync('sha256', pair.computeSecret(theirs), auth, info, 32));
      const derive = (name: string, length: number) =>
        Buffer.from(hkdfSync('sha256', seed, data.subarray(0, 16), `Content-Encoding: ${name}\0`, length));
      const open = createDecipheriv('aes-128-gcm', derive('aes128gcm', 16), derive('nonce', 12));
      open.setAuthTag(data.subarray(-16));
      const plain = Buffer.concat([open.update(data.subarray(86, -16)), open.final()]);
      return JSON.parse(plain.subarray(0, plain.lastIndexOf(2)).toString());
    },
  };
};
const as = (id: string, apps: string[] | null = null) => ({ me: { id, name: id, apps } as Me }) as Who;

describe('push messages', () => {
  const setup = () => {
    const core = fakeCore();
    core.db.migrate(migrations);
    const people: Record<string, Me> = { alex: as('alex').me, guest: as('guest', ['jellyfin']).me };
    core.access.me = (id) => people[id] ?? null;
    const posts: { endpoint: string; body: Uint8Array }[] = [];
    const answers: Record<string, number> = {};
    const push = createPush(core, async (endpoint, _, body) => {
      posts.push({ endpoint, body });
      return answers[endpoint] ?? 201;
    });
    return { core, push, posts, answers };
  };

  it('encrypts for the browser and sends only what a person may see', async () => {
    const { push, posts } = setup();
    const [first, second] = [browser(), browser()];
    push.add({ endpoint: 'https://push.example.com/1', keys: first.keys, name: 'Phone' }, as('alex'));
    push.add({ endpoint: 'https://push.example.com/2', keys: second.keys, name: 'Laptop' }, as('guest'));
    const issue = { app: 'immich' } as Issue;
    await push.send((mayRead) =>
      mayRead(issue) ? { title: 'Immich is down', text: 'Out of memory', tone: 'bad' } : null,
    );
    expect(posts.map(({ endpoint }) => endpoint)).toEqual(['https://push.example.com/1']);
    expect(first.read(posts[0]!.body)).toEqual({ title: 'Immich is down', text: 'Out of memory', tone: 'bad' });
  });

  it('forgets devices that are gone and accounts that are removed', async () => {
    const { core, push, answers } = setup();
    push.add({ endpoint: 'https://push.example.com/1', keys: browser().keys, name: 'Phone' }, as('alex'));
    push.add({ endpoint: 'https://push.example.com/2', keys: browser().keys, name: 'Laptop' }, as('guest'));
    answers['https://push.example.com/1'] = 410;
    await push.send(() => ({ title: 'a', text: 'b', tone: 'ok' }));
    expect(push.count()).toBe(1);
    core.bus.emit('access', { account: 'guest', gone: true });
    expect(push.count()).toBe(0);
  });

  it('refuses addresses that are not a push service', () => {
    const { push } = setup();
    for (const endpoint of [
      'http://push.example.com/1',
      'https://192.168.1.1/x',
      'https://[::1]/x',
      'https://localhost/x',
    ])
      expect(() => push.add({ endpoint, keys: browser().keys, name: 'x' }, as('alex'))).toThrow('not valid');
    expect(() =>
      push.add(
        { endpoint: 'https://push.example.com/1', keys: { p256dh: 'AAAA', auth: 'AAAA' }, name: 'x' },
        as('alex'),
      ),
    ).toThrow();
  });

  it('keeps its own keys', () => {
    const { core, push } = setup();
    expect(createPush(core).publicKey).toBe(push.publicKey);
    expect(Buffer.from(push.publicKey, 'base64url')).toHaveLength(65);
  });
});
