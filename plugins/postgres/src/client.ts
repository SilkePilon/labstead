import { HostError, type TcpPipe } from '@labstead/sdk';
import { bigEndian, bytesOf, Inlet, joined, readBig, textOf } from '../../_database/bytes.ts';
import { Scram } from '../../_database/scram.ts';
import type { Any } from '../../_media/api.ts';

const VERSION = 196_608;
const ASK_TLS = 80_877_103;
const SCRAM = 'SCRAM-SHA-256';
const sign = { ok: 0, plain: 3, md5: 5, start: 10, go: 11, end: 12 } as const;
const wrong = new Set(['28P01', '28000']);

export type Row = Record<string, string | null>;
interface Message {
  type: string;
  body: Uint8Array;
}

const closed = (text: string) => joined(bytesOf(text), new Uint8Array(1));
const framed = (type: string, body: Uint8Array) => joined(bytesOf(type), bigEndian(body.length + 4, 4), body);

const partsOf = (body: Uint8Array) =>
  Object.fromEntries(
    textOf(body)
      .split('\0')
      .filter(Boolean)
      .map((part) => [part[0]!, part.slice(1)]),
  );

function refusal(body: Uint8Array): HostError {
  const { C: code = '', M: text = 'The server refuses' } = partsOf(body);
  if (wrong.has(code))
    return new HostError('login', text.includes('no pg_hba.conf entry') ? text : 'The user or password is wrong');
  if (code === '3D000') return new HostError('input', `There is no database with this name: ${text}`);
  if (code === '42501') return new HostError('denied', `This user may not read that: ${text}`);
  return new HostError(code.startsWith('53') ? 'limit' : 'service', text);
}

export class Postgres {
  readonly #pipe: TcpPipe;
  readonly #inlet: Inlet;

  private constructor(pipe: TcpPipe) {
    this.#pipe = pipe;
    this.#inlet = new Inlet(pipe);
  }

  static async open(lab: Any, place: string): Promise<Postgres> {
    const pipe = await lab.tcp(place, { timeout: '5s' });
    const client = new Postgres(pipe);
    try {
      await client.#encrypt();
      await client.#signIn(lab);
      return client;
    } catch (error) {
      client.close();
      throw error;
    }
  }

  async #encrypt(): Promise<void> {
    await this.#pipe.send(joined(bigEndian(8, 4), bigEndian(ASK_TLS, 4)));
    const answer = textOf(await this.#inlet.take(1));
    if (answer === 'S' && this.#inlet.isEmpty) await this.#pipe.secure();
    else if (answer !== 'N') throw new HostError('answer', 'This is not a PostgreSQL server');
  }

  async #read(): Promise<Message> {
    const head = await this.#inlet.take(5);
    return { type: String.fromCharCode(head[0]!), body: await this.#inlet.take(readBig(head, 1, 4) - 4) };
  }

  async #signIn(lab: Any): Promise<void> {
    const { user, database } = lab.config;
    const facts = { user, database: database || 'postgres', application_name: 'labstead' };
    const names = Object.entries(facts).flatMap(([name, value]) => [closed(name), closed(String(value))]);
    const start = joined(bigEndian(VERSION, 4), ...names, new Uint8Array(1));
    await this.#pipe.send(joined(bigEndian(start.length + 4, 4), start));
    const scram = new Scram(lab, { kind: 'sha256', secret: lab.secret('password'), user: '' });
    for (;;) {
      const { type, body } = await this.#read();
      if (type === 'E') throw refusal(body);
      if (type === 'Z') return;
      if (type === 'R') await this.#prove(lab, scram, body);
    }
  }

  async #prove(lab: Any, scram: Scram, body: Uint8Array): Promise<void> {
    const rest = body.subarray(4);
    switch (readBig(body, 0, 4)) {
      case sign.ok:
        return;
      case sign.plain: {
        const size = await lab.secretSize('password');
        await this.#pipe.send(joined(bytesOf('p'), bigEndian(size + 5, 4)));
        await this.#pipe.send(lab.secret('password'));
        return this.#pipe.send(new Uint8Array(1));
      }
      case sign.md5: {
        const inner = await lab.hash('md5', `${lab.secret('password')}${lab.config.user}`);
        const proof = await lab.hash('md5', joined(bytesOf(inner), rest));
        return this.#pipe.send(framed('p', closed(`md5${proof}`)));
      }
      case sign.start: {
        if (!textOf(rest).split('\0').includes(SCRAM)) break;
        const first = bytesOf(scram.first());
        return this.#pipe.send(framed('p', joined(closed(SCRAM), bigEndian(first.length, 4), first)));
      }
      case sign.go:
        return this.#pipe.send(framed('p', bytesOf(await scram.answer(textOf(rest)))));
      case sign.end:
        return scram.check(textOf(rest));
    }
    throw new HostError('login', 'The server asks for a kind of sign-in that is not supported');
  }

  async query(text: string): Promise<Row[]> {
    await this.#pipe.send(framed('Q', closed(text)));
    const rows: Row[] = [];
    let names: string[] = [];
    let fault: HostError | undefined;
    for (;;) {
      const { type, body } = await this.#read();
      if (type === 'T') names = namesOf(body);
      else if (type === 'D') rows.push(rowOf(names, body));
      else if (type === 'E') fault = refusal(body);
      else if (type === 'Z') {
        if (fault) throw fault;
        return rows;
      }
    }
  }

  close(): void {
    this.#pipe.close();
  }
}

function namesOf(body: Uint8Array): string[] {
  const names: string[] = [];
  const facts = 18;
  for (let at = 2; names.length < readBig(body, 0, 2); ) {
    const end = body.indexOf(0, at);
    names.push(textOf(body.subarray(at, end)));
    at = end + 1 + facts;
  }
  return names;
}

function rowOf(names: string[], body: Uint8Array): Row {
  let at = 2;
  return Object.fromEntries(
    names.map((name) => {
      const size = readBig(body, at, 4) | 0;
      const value = size < 0 ? null : textOf(body.subarray(at + 4, at + 4 + size));
      at += 4 + Math.max(0, size);
      return [name, value];
    }),
  );
}
