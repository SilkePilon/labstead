import { HostError, type TcpPipe } from '@labstead/sdk';
import type { Any } from '../../_notify/message.ts';
import { helpOf, type Server } from './servers.ts';

interface Reply {
  code: number;
  lines: string[];
}
const WAIT = 15_000;
const MOST_REPLY = 64 * 1024;
const encoder = new TextEncoder();
export const base64 = (data: string | Uint8Array): string => {
  const bytes = typeof data === 'string' ? encoder.encode(data) : data;
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
};

export class Refused extends HostError {
  readonly status: number;

  constructor({ code, lines }: Reply, what: string) {
    const text = lines
      .map((line) => line.replace(/^\d\.\d+\.\d+ /, ''))
      .join(' ')
      .slice(0, 200);
    super(code >= 500 ? 'input' : 'service', `${what}: ${text || code}`);
    this.status = code;
  }
}

export class Smtp {
  #pipe: TcpPipe;
  #reading: AsyncIterator<Uint8Array>;
  #decoder = new TextDecoder();
  #text = '';
  #can = new Map<string, string>();
  #secure: boolean;
  #host: string;

  private constructor(pipe: TcpPipe, { host, port }: Server) {
    this.#pipe = pipe;
    this.#reading = pipe[Symbol.asyncIterator]();
    this.#secure = port === 465;
    this.#host = host;
  }

  static async open(lab: Any, server: Server): Promise<Smtp> {
    const pipe = await lab.tcp(`${server.host}:${server.port}`, { tls: server.port === 465, timeout: '10s' });
    const smtp = new Smtp(pipe, server);
    const timer = setTimeout(() => pipe.close(), WAIT);
    try {
      await smtp.#expect(220, 'The mail server does not accept connections');
      await smtp.#hello();
      if (!smtp.#secure && smtp.#can.has('STARTTLS')) await smtp.#encrypt();
      return smtp;
    } catch (error) {
      pipe.close();
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async signIn(user: string, secret: string): Promise<void> {
    if (!this.#secure)
      throw new HostError('input', 'The mail server offers no encryption, so the password is not sent. Try port 465');
    const ways = (this.#can.get('AUTH') ?? '').toUpperCase().split(' ');
    if (ways.includes('PLAIN')) await this.#say(`AUTH PLAIN ${base64(`\0${user}\0${secret}`)}`);
    else if (ways.includes('LOGIN')) {
      await this.#say('AUTH LOGIN');
      await this.#expect(334, 'Sign-in failed');
      await this.#say(base64(user));
      await this.#expect(334, 'Sign-in failed');
      await this.#say(base64(secret));
    } else throw new HostError('login', 'The mail server does not allow sign-in with a password');
    const reply = await this.#read();
    if (reply.code === 235) return;
    if (reply.code < 500) throw new Refused(reply, 'Sign-in failed');
    throw new HostError('login', helpOf(this.#host) ?? 'The user name or password is wrong');
  }

  async envelope(from: string, to: string[], mayWait = false): Promise<void> {
    await this.#say(`MAIL FROM:<${from}>`);
    await this.#expect(250, `The sender ${from} is refused`);
    for (const address of to) {
      await this.#say(`RCPT TO:<${address}>`);
      const reply = await this.#read();
      if (reply.code >= 500 || (reply.code >= 400 && !mayWait))
        throw new Refused(reply, `The recipient ${address} is refused`);
    }
  }

  async data(mail: string): Promise<void> {
    await this.#say('DATA');
    await this.#expect(354, 'The message is refused');
    await this.#pipe.send(`${mail.replace(/^\./gm, '..')}\r\n.\r\n`);
    await this.#expect(250, 'The message is refused');
  }

  async close(): Promise<void> {
    const timer = setTimeout(() => this.#pipe.close(), 1000);
    await this.#pipe
      .send('QUIT\r\n')
      .then(() => this.#read())
      .catch(() => undefined);
    clearTimeout(timer);
    this.#pipe.close();
  }

  async #hello(): Promise<void> {
    await this.#say('EHLO [127.0.0.1]');
    const { lines } = await this.#expect(250, 'The mail server refuses the connection');
    this.#can = new Map(
      lines.slice(1).map((line) => {
        const [name = '', ...rest] = line.replace(/^AUTH=/i, 'AUTH ').split(' ');
        return [name.toUpperCase(), rest.join(' ')];
      }),
    );
  }

  async #encrypt(): Promise<void> {
    await this.#say('STARTTLS');
    await this.#expect(220, 'The mail server cannot encrypt');
    if (this.#text) throw new HostError('answer', 'The mail server sent data before the encryption began');
    await this.#pipe.secure();
    this.#secure = true;
    await this.#hello();
  }

  #say(line: string): Promise<void> {
    return this.#pipe.send(`${line.replace(/[\r\n]/g, ' ')}\r\n`);
  }

  async #expect(code: number, what: string): Promise<Reply> {
    const reply = await this.#read();
    if (reply.code !== code) throw new Refused(reply, what);
    return reply;
  }

  async #read(): Promise<Reply> {
    const lines: string[] = [];
    for (;;) {
      const end = this.#text.indexOf('\n');
      if (end < 0) {
        const { done, value } = await this.#reading.next();
        if (done) throw new HostError('connect', 'The mail server closed the connection');
        this.#text += this.#decoder.decode(value, { stream: true });
        if (this.#text.length > MOST_REPLY) throw new HostError('answer', 'This is not a mail server');
        continue;
      }
      const [, code, more, text] = /^(\d{3})([ -]?)(.*?)\r?$/.exec(this.#text.slice(0, end)) ?? [];
      this.#text = this.#text.slice(end + 1);
      if (!code) throw new HostError('answer', 'This is not a mail server');
      lines.push(text!);
      if (more !== '-') return { code: Number(code), lines };
    }
  }
}
