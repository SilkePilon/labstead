import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { isIP } from 'node:net';
import type { Issue } from '@labstead/protocol';
import type { Message } from '@labstead/sdk';
import { privateAddresses } from '../config.ts';
import type { Core, Who } from '../core.ts';
import { Problem } from '../problem.ts';
import { authorize, encrypt, isTarget, MOST_BYTES, makeKeys, type PushKeys } from './webpush.ts';

const MOST_PER_ACCOUNT = 20;
const LIFE_SECONDS = 24 * 60 * 60;
const TIMEOUT = 15_000;
const CONTACT = 'https://github.com/SilkePilon/labstead';

interface Subscription {
  endpoint: string;
  account: string;
  name: string;
  keys: string;
}
type Send = (endpoint: string, headers: Record<string, string>, body: Uint8Array) => Promise<number>;

const isPrivate = (address: string) => privateAddresses.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4');

const post: Send = async (endpoint, headers, body) => {
  const { hostname } = new URL(endpoint);
  const { address, family } = await lookup(hostname);
  if (isPrivate(address)) throw new Error('The push address is not on the internet');
  return new Promise((resolve, reject) => {
    const call = request(
      endpoint,
      {
        method: 'POST',
        headers,
        timeout: TIMEOUT,
        lookup: (_, options, done) => (options.all ? done(null, [{ address, family }]) : done(null, address, family)),
      },
      (answer) => {
        answer.resume();
        resolve(answer.statusCode ?? 0);
      },
    );
    call.on('timeout', () => call.destroy(new Error('The push service did not answer')));
    call.on('error', reject);
    call.end(body);
  });
};

export const createPush = (core: Core, send: Send = post) => {
  const log = core.log('alerts');
  const readKeys = (): PushKeys => {
    const stored = core.db.get<{ value: string }>('SELECT value FROM alerts_keys WHERE name = ?', 'push');
    if (stored) return JSON.parse(core.secrets.open(stored.value));
    const keys = makeKeys();
    core.db.run('INSERT INTO alerts_keys (name, value) VALUES (?, ?)', 'push', core.secrets.seal(JSON.stringify(keys)));
    return keys;
  };
  const keys = readKeys();
  const list = () => core.db.all<Subscription>('SELECT endpoint, account, name, keys FROM alerts_push ORDER BY added');
  const forget = (endpoint: string) => core.db.run('DELETE FROM alerts_push WHERE endpoint = ?', endpoint);

  const deliver = async ({ endpoint, keys: sealed, account }: Subscription, { parts: _, ...message }: Message) => {
    const target = { endpoint, ...(JSON.parse(core.secrets.open(sealed)) as { p256dh: string; auth: string }) };
    let body = Buffer.from(JSON.stringify(message));
    if (body.length > MOST_BYTES) body = Buffer.from(JSON.stringify({ ...message, text: message.text.slice(0, 800) }));
    const status = await send(
      endpoint,
      {
        authorization: authorize(endpoint, keys, CONTACT),
        'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream',
        ttl: String(LIFE_SECONDS),
        urgency: message.tone === 'bad' ? 'high' : 'normal',
      },
      encrypt(body, target),
    );
    if (status === 404 || status === 410) {
      forget(endpoint);
      log.debug('A device no longer accepts messages', { account });
    } else if (status < 200 || status > 299) throw new Error(`The push service answered ${status}`);
  };

  core.bus.on('access', ({ account, gone }) => {
    if (gone) core.db.run('DELETE FROM alerts_push WHERE account = ?', account);
  });

  return {
    publicKey: keys.publicKey,
    count: () => list().length,
    add(
      { endpoint, keys: given, name }: { endpoint: string; keys: { p256dh: string; auth: string }; name: string },
      { me }: Who,
    ) {
      const { protocol, hostname } = new URL(endpoint);
      if (
        protocol !== 'https:' ||
        isIP(hostname.replace(/[[\]]/g, '')) !== 0 ||
        !hostname.includes('.') ||
        !isTarget({ endpoint, ...given })
      )
        throw new Problem(422, 'push', 'This browser gave a push address that is not valid');
      const own = core.db.get<{ n: number }>(
        'SELECT count(*) AS n FROM alerts_push WHERE account = ? AND endpoint <> ?',
        me.id,
        endpoint,
      )!.n;
      if (own >= MOST_PER_ACCOUNT)
        core.db.run(
          'DELETE FROM alerts_push WHERE endpoint = (SELECT endpoint FROM alerts_push WHERE account = ? ORDER BY added LIMIT 1)',
          me.id,
        );
      core.db.run(
        'INSERT OR REPLACE INTO alerts_push (endpoint, account, name, keys, added) VALUES (?, ?, ?, ?, ?)',
        ...[
          endpoint,
          me.id,
          name,
          core.secrets.seal(JSON.stringify({ p256dh: given.p256dh, auth: given.auth })),
          Date.now(),
        ],
      );
    },
    remove(endpoint: string, { me }: Who) {
      core.db.run('DELETE FROM alerts_push WHERE endpoint = ? AND account = ?', endpoint, me.id);
    },
    async send(compose: (mayRead: (issue: Issue) => boolean) => Message | null, only?: string) {
      const faults: string[] = [];
      let sent = 0;
      for (const subscription of list()) {
        if (only && subscription.account !== only) continue;
        const me = core.access.me(subscription.account);
        if (!me) continue;
        const message = compose(({ app }) => me.apps === null || (app !== undefined && me.apps.includes(app)));
        if (!message) continue;
        try {
          await deliver(subscription, message);
          sent++;
        } catch (error) {
          faults.push(`${subscription.name}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      return { sent, faults };
    },
  };
};
export type Push = ReturnType<typeof createPush>;
