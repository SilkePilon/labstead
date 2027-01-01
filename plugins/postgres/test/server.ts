import { createHash, createHmac, pbkdf2Sync } from 'node:crypto';
import { talk } from '@labstead/kit/test';
import { markSecret } from '@labstead/sdk/runtime';

const password = markSecret('password');
const asksForTls = (text: string) => text.startsWith('\0\0\0\b');
const number = (value: number, size = 4) => {
  const bytes = Buffer.alloc(size);
  bytes.writeIntBE(value, 0, size);
  return bytes;
};
const message = (type: string, ...parts: (string | Buffer)[]) => {
  const body = Buffer.concat(parts.map((part) => Buffer.from(part)));
  return Buffer.concat([Buffer.from(type), number(body.length + 4), body]);
};
const ready = message('Z', 'I');
const signedIn = [message('R', number(0)), message('S', 'server_version\0' + '18.7\0'), ready];
export const failure = (code: string, text: string) => message('E', `SFATAL\0C${code}\0M${text}\0\0`);

type Row = Record<string, string | null>;
const table = (rows: Row[]) => {
  const names = Object.keys(rows[0] ?? {});
  const facts = Buffer.alloc(18);
  return [
    message('T', number(names.length, 2), ...names.flatMap((name) => [`${name}\0`, facts])),
    ...rows.map((row) =>
      message(
        'D',
        number(names.length, 2),
        ...Object.values(row).flatMap((value) =>
          value === null ? [number(-1)] : [number(Buffer.byteLength(value)), value],
        ),
      ),
    ),
    message('C', 'SELECT\0'),
    ready,
  ];
};

const hmac = (key: Buffer, text: string) => createHmac('sha256', key).update(text).digest();
function scram() {
  const salt = Buffer.from('made-up-salt');
  const rounds = 4096;
  let bare = '';
  let challenge = '';
  return {
    start: (text: string) => {
      bare = /n=.*$/.exec(text)![0];
      challenge = `r=${/r=(.*)$/.exec(bare)![1]}server,s=${salt.toString('base64')},i=${rounds}`;
      return [message('R', number(11), challenge)];
    },
    end: (text: string) => {
      const [, start, proof] = /(c=.*),p=(.*)$/.exec(text)!;
      const salted = pbkdf2Sync(password, salt, rounds, 32, 'sha256');
      const key = hmac(salted, 'Client Key');
      const talkText = `${bare},${challenge},${start}`;
      const signature = hmac(createHash('sha256').update(key).digest(), talkText);
      const expected = Buffer.from(key.map((byte, at) => byte ^ signature[at]!)).toString('base64');
      if (proof !== expected) return [failure('28P01', 'password authentication failed')];
      const proven = hmac(hmac(salted, 'Server Key'), talkText).toString('base64');
      return [message('R', number(12), `v=${proven}`), ...signedIn];
    },
  };
}

export interface Served {
  rows: Record<string, Row[]>;
  refuses?: Buffer;
  md5?: boolean;
  plain?: boolean;
}
export function postgres({ rows, refuses, md5, plain }: Served) {
  const asked: string[] = [];
  const session = () => {
    const sign = scram();
    let typed = '';
    return (text: string) => {
      if (text.startsWith('Q')) {
        asked.push(text);
        const found = Object.keys(rows).find((part) => text.includes(part));
        return found ? table(rows[found]!) : [failure('42601', 'unknown question'), ready];
      }
      if (text.includes('application_name')) {
        if (refuses) return [refuses];
        if (md5) return [message('R', number(5), Buffer.from([1, 2, 3, 255]))];
        if (plain) return [message('R', number(3))];
        return [message('R', number(10), 'SCRAM-SHA-256\0\0')];
      }
      if (text.includes('n,,')) return sign.start(text);
      if (text.includes('c=biws')) return sign.end(text);
      if (md5) {
        const inner = createHash('md5').update(`${password}labstead`).digest('hex');
        const proof = createHash('md5')
          .update(inner)
          .update(Buffer.from([1, 2, 3, 255]))
          .digest('hex');
        return text.includes(`md5${proof}`) ? signedIn : [failure('28P01', 'wrong')];
      }
      if (plain) {
        typed += text;
        return typed.endsWith(`${password}\0`) ? signedIn : [];
      }
      return [];
    };
  };
  let current = session();
  return {
    asked,
    server: talk((text) => {
      if (!asksForTls(text)) return current(text);
      current = session();
      return ['N'];
    }),
  };
}
