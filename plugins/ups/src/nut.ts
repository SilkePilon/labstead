import { HostError } from '@labstead/sdk';
import type { Reading } from '../../_ups/reading.ts';
import { lost, nameOf, readingOf } from '../../_ups/values.ts';
import { textLines } from './lines.ts';
import type { UpsLab } from './options.ts';

const UNREADABLE = ['DATA-STALE', 'DRIVER-NOT-CONNECTED'];

const problems: Record<string, [code: 'login' | 'denied' | 'missing' | 'service' | 'input', text: string]> = {
  'ACCESS-DENIED': ['denied', 'The user or password is wrong, or the user may not run commands'],
  'USERNAME-REQUIRED': ['login', 'The NUT server asks for a user and password'],
  'PASSWORD-REQUIRED': ['login', 'The NUT server asks for a user and password'],
  'UNKNOWN-UPS': ['missing', 'The NUT server does not know this UPS anymore'],
  'CMD-NOT-SUPPORTED': ['input', 'This UPS does not support that command'],
  'DATA-STALE': ['service', 'The NUT server has lost contact with the UPS'],
  'DRIVER-NOT-CONNECTED': ['service', 'The driver of the UPS does not run on the NUT server'],
};

export class NutRefusal extends HostError {
  readonly word: string;

  constructor(word: string) {
    const [code, text] = problems[word] ?? ['service', `The NUT server answers ${word}`];
    super(code, text);
    this.word = word;
  }
}

export const words = (line: string): string[] =>
  [...line.matchAll(/"((?:\\.|[^"\\])*)"|((?:\\.|[^\s\\])+)/g)].map(([, quoted, plain]) =>
    (quoted ?? plain ?? '').replace(/\\(.)/g, '$1'),
  );

export class NutSession {
  readonly #send: (text: string) => Promise<void>;
  readonly #lines: AsyncGenerator<string>;
  readonly #close: () => void;

  private constructor(send: (text: string) => Promise<void>, lines: AsyncGenerator<string>, close: () => void) {
    this.#send = send;
    this.#lines = lines;
    this.#close = close;
  }

  static async open(lab: UpsLab, place: string): Promise<NutSession> {
    const pipe = await lab.tcp(place, { timeout: '5s' });
    const session = new NutSession(
      (text) => pipe.send(text),
      textLines(pipe),
      () => pipe.close(),
    );
    try {
      if (lab.config.user) {
        await session.ask(`USERNAME ${lab.config.user}`);
        await session.ask(`PASSWORD ${lab.secret('password')}`);
      }
      return session;
    } catch (error) {
      session.close();
      throw error;
    }
  }

  async #read(): Promise<string> {
    const { value, done } = await this.#lines.next();
    if (done) throw new HostError('answer', 'The NUT server closed the connection');
    if (value.startsWith('ERR ')) throw new NutRefusal(value.slice(4).split(' ')[0]!);
    return value;
  }

  async ask(line: string): Promise<string> {
    await this.#send(`${line}\n`);
    return this.#read();
  }

  async list(query: string): Promise<string[][]> {
    const first = await this.ask(`LIST ${query}`);
    if (!first.startsWith('BEGIN LIST')) throw new HostError('answer', 'This is not a NUT server');
    const found: string[][] = [];
    for (let line = await this.#read(); !line.startsWith('END LIST'); line = await this.#read())
      found.push(words(line));
    return found;
  }

  close(): void {
    this.#close();
  }
}

const commands = new Map<string, string[]>();

async function commandsOf(session: NutSession, ups: string): Promise<string[]> {
  const known = commands.get(ups);
  if (known) return known;
  const found = (await session.list(`CMD ${ups}`)).map(([, , name = '']) => name);
  commands.set(ups, found);
  return found;
}

export async function readNut(lab: UpsLab, place: string): Promise<Reading[]> {
  const session = await NutSession.open(lab, place);
  try {
    const readings: Reading[] = [];
    for (const [, id = '', description = ''] of await session.list('UPS')) {
      try {
        const rows = await session.list(`VAR ${id}`);
        const values = Object.fromEntries(rows.map(([, , name = '', value = '']) => [name, value]));
        readings.push({
          id,
          place: `${place}/${id}`,
          ...readingOf(id, description, values, await commandsOf(session, id)),
        });
      } catch (error) {
        if (!(error instanceof NutRefusal) || !UNREADABLE.includes(error.word)) throw error;
        commands.delete(id);
        readings.push({ ...lost(id, nameOf(description) ?? id), place: `${place}/${id}` });
      }
    }
    return readings;
  } finally {
    session.close();
  }
}

export async function testNut(lab: UpsLab, place: string): Promise<{ version?: string; names: string[] }> {
  const session = await NutSession.open(lab, place);
  try {
    const names = (await session.list('UPS')).map(([, id = '']) => id);
    const version = /upsd ([\d.]+)/.exec(await session.ask('VER'))?.[1];
    return { version, names };
  } finally {
    session.close();
  }
}

export async function runNut(lab: UpsLab, place: string, ups: string, command: string): Promise<void> {
  const session = await NutSession.open(lab, place);
  try {
    await session.ask(`INSTCMD ${ups} ${command}`);
  } finally {
    session.close();
  }
}
