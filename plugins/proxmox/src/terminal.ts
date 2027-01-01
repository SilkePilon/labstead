import { HostError, type Item, type Shell, type Socket } from '@labstead/sdk';
import { read, socketPath, write } from './api.ts';
import { ready } from './basics.ts';
import { hasSerial } from './guest-config.ts';
import { nodeOf } from './memory.ts';
import type { ProxmoxLab } from './options.ts';
import { isGuest, ownId, readPlace } from './places.ts';
import { guestPath } from './power.ts';
import type { Config } from './shapes.ts';
import { onNode, sshWorks } from './ssh.ts';

interface Ticket {
  port: number | string;
  ticket: string;
  user: string;
}

const KEEP_ALIVE = 30_000;

class ConsoleShell implements Shell {
  readonly #socket: Socket;
  readonly #encoder = new TextEncoder();
  readonly #reading: AsyncIterator<string | Uint8Array>;
  #first: Uint8Array | undefined;
  #timer: number | undefined;

  private constructor(socket: Socket, reading: AsyncIterator<string | Uint8Array>, first: Uint8Array) {
    this.#socket = socket;
    this.#reading = reading;
    this.#first = first.byteLength > 0 ? first : undefined;
    this.#stayAlive();
  }

  static async open(socket: Socket, { user, ticket }: Ticket): Promise<ConsoleShell> {
    const reading = socket[Symbol.asyncIterator]();
    const [{ value, done }] = await Promise.all([reading.next(), socket.send(`${user}:${ticket}\n`)]);
    const answer = typeof value === 'string' ? new TextEncoder().encode(value) : value;
    if (done || !answer || new TextDecoder().decode(answer.subarray(0, 2)) !== 'OK') {
      socket.close();
      throw new HostError(
        'denied',
        'Proxmox VE refused the console. Consoles with an API token need Proxmox VE 9.0.14 or newer, or SSH access',
      );
    }
    return new ConsoleShell(socket, reading, answer.subarray(2));
  }

  #stayAlive(): void {
    this.#timer = setTimeout(() => {
      this.#socket.send('2').then(
        () => this.#stayAlive(),
        () => {},
      );
    }, KEEP_ALIVE);
  }

  async send(data: string | Uint8Array): Promise<void> {
    const bytes = typeof data === 'string' ? this.#encoder.encode(data) : data;
    const head = this.#encoder.encode(`0:${bytes.byteLength}:`);
    const message = new Uint8Array(head.byteLength + bytes.byteLength);
    message.set(head);
    message.set(bytes, head.byteLength);
    await this.#socket.send(message);
  }

  resize(cols: number, rows: number): Promise<void> {
    return this.#socket.send(`1:${cols}:${rows}:`);
  }

  async end(): Promise<void> {
    this.close();
  }

  close(): void {
    clearTimeout(this.#timer);
    this.#socket.close();
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<Uint8Array> {
    if (this.#first) yield this.#first;
    try {
      for (;;) {
        const { value, done } = await this.#reading.next();
        if (done) return;
        yield typeof value === 'string' ? this.#encoder.encode(value) : value;
      }
    } finally {
      this.close();
    }
  }
}

export async function openTerminal(
  lab: ProxmoxLab,
  { item, cols, rows }: { item: Item; cols: number; rows: number },
): Promise<Shell> {
  await ready(lab);
  const place = readPlace(ownId(item, lab.connection.id));
  const node = isGuest(place) ? nodeOf(place.vmid) : place.node;
  const container = isGuest(place) && place.type === 'lxc';
  if ((container || !isGuest(place)) && (await sshWorks(lab))) {
    const inside = container ? `pct enter ${place.vmid}` : 'exec /bin/bash -l';
    return lab.ssh.shell({ cols, rows, command: onNode(node, inside, true) });
  }
  if (isGuest(place) && !container && !hasSerial(await read<Config>(lab, `${guestPath(place)}/config`)))
    throw new HostError('denied', `${item.name} has no serial port. Add one under Hardware in Proxmox VE`);
  const path = isGuest(place) ? `/nodes/${node}/${place.type}/${place.vmid}` : `/nodes/${node}`;
  const ticket = await write<Ticket>(lab, 'POST', `${path}/termproxy`);
  const query = { port: String(ticket.port), vncticket: ticket.ticket };
  const socket = await lab.socket(socketPath(`${path}/vncwebsocket`, query), { protocols: ['binary'] });
  const shell = await ConsoleShell.open(socket, ticket);
  await shell.resize(cols, rows);
  return shell;
}
