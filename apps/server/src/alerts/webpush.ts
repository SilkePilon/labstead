import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto';

const CURVE = 'prime256v1';
const RECORD = 4096;
const TOKEN_LIFE = 12 * 60 * 60;
export const MOST_BYTES = RECORD - 17;

export interface PushKeys {
  publicKey: string;
  privateKey: string;
}
export interface Target {
  endpoint: string;
  p256dh: string;
  auth: string;
}

const text64 = (data: Uint8Array | string) => Buffer.from(data).toString('base64url');
const from64 = (text: string) => Buffer.from(text, 'base64url');

const newPair = () => {
  const pair = createECDH(CURVE);
  pair.generateKeys();
  return pair;
};
export const makeKeys = (): PushKeys => {
  const pair = newPair();
  return { publicKey: text64(pair.getPublicKey()), privateKey: text64(pair.getPrivateKey()) };
};

export const isTarget = ({ p256dh, auth }: Target) => {
  const key = from64(p256dh);
  return key.length === 65 && key[0] === 4 && from64(auth).length === 16;
};

export const encrypt = (plain: Uint8Array, { p256dh, auth }: Target, salt = randomBytes(16), own = newPair()) => {
  const theirs = from64(p256dh);
  const ours = own.getPublicKey();
  const shared = own.computeSecret(theirs);
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), theirs, ours]);
  const seed = Buffer.from(hkdfSync('sha256', shared, from64(auth), info, 32));
  const key = Buffer.from(hkdfSync('sha256', seed, salt, 'Content-Encoding: aes128gcm\0', 16));
  const nonce = Buffer.from(hkdfSync('sha256', seed, salt, 'Content-Encoding: nonce\0', 12));
  const cipher = createCipheriv('aes-128-gcm', key, nonce);
  const head = Buffer.alloc(21);
  salt.copy(head);
  head.writeUInt32BE(RECORD, 16);
  head[20] = ours.length;
  return Buffer.concat([
    head,
    ours,
    cipher.update(plain),
    cipher.update(Buffer.from([2])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
};
export const authorize = (endpoint: string, { publicKey, privateKey }: PushKeys, contact: string, now = Date.now()) => {
  const point = from64(publicKey);
  const key = createPrivateKey({
    format: 'jwk',
    key: { kty: 'EC', crv: 'P-256', d: privateKey, x: text64(point.subarray(1, 33)), y: text64(point.subarray(33)) },
  });
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + TOKEN_LIFE, sub: contact };
  const body = `${text64(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))}.${text64(JSON.stringify(claims))}`;
  const signature = sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${body}.${text64(signature)}, k=${publicKey}`;
};
