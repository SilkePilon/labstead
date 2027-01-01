import { createECDH, createPublicKey, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { authorize, encrypt, makeKeys } from '../../src/alerts/webpush.ts';

const from64 = (text: string) => Buffer.from(text, 'base64url');

describe('web push', () => {
  it('gives the example of RFC 8291', () => {
    const own = createECDH('prime256v1');
    own.setPrivateKey(from64('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'));
    const body = encrypt(
      Buffer.from('When I grow up, I want to be a watermelon'),
      {
        endpoint: '',
        p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
        auth: 'BTBZMqHH6r4Tts7J_aSIgg',
      },
      from64('DGv6ra1nlYgDCS1FRnbzlw'),
      own,
    );
    expect(body.toString('base64url')).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  it('signs a token that the push service can check', () => {
    const keys = makeKeys();
    const header = authorize('https://push.example.com/abc', keys, 'https://home.example.com', 1_000_000_000_000);
    const [, token, key] = /^vapid t=(.+), k=(.+)$/.exec(header)!;
    expect(key).toBe(keys.publicKey);
    const [head, claims, signature] = token!.split('.') as [string, string, string];
    expect(JSON.parse(from64(claims).toString())).toEqual({
      aud: 'https://push.example.com',
      exp: 1_000_043_200,
      sub: 'https://home.example.com',
    });
    const point = from64(keys.publicKey);
    const publicKey = createPublicKey({
      format: 'jwk',
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: point.subarray(1, 33).toString('base64url'),
        y: point.subarray(33).toString('base64url'),
      },
    });
    expect(
      verify(
        'sha256',
        Buffer.from(`${head}.${claims}`),
        { key: publicKey, dsaEncoding: 'ieee-p1363' },
        from64(signature),
      ),
    ).toBe(true);
  });
});
