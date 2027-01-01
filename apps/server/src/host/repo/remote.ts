import type { Duplex } from 'node:stream';
import type { RepoServer } from '@labstead/sdk';
import { HostError } from '@labstead/sdk/runtime';
import { Exchange } from '../http/exchange.ts';
import { readAddress, showPlace } from '../net/addresses.ts';
import { dial } from '../net/dial.ts';
import { quote } from '../ssh/quote.ts';
import type { Work } from '../work.ts';
import type { Asked, Remote, Service } from './relay.ts';

const FIRST_WORDS = 400;
const encoded = (path: string) =>
  path
    .split('/')
    .map((name) => {
      try {
        return encodeURIComponent(decodeURIComponent(name));
      } catch {
        return encodeURIComponent(name);
      }
    })
    .join('/');
const plain = (path: string) => {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
};

export const schemeOf = ({ context }: Work, server?: RepoServer) => {
  const read = readAddress(server?.address ?? context.link.address ?? '', 'http');
  if (!read?.host) throw new HostError('input', 'The address is not complete');
  if (!['http', 'https', 'ssh', 'git'].includes(read.scheme))
    throw new HostError('input', `Repositories are not reachable over ${read.scheme}`);
  return read;
};

const loginOf = ({ user = '', password = '' }: Partial<RepoServer> = {}): Record<string, string> =>
  password ? { authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}` } : {};

function webRemote(work: Work, path: string, signal: AbortSignal, server?: RepoServer): Remote {
  const { scheme, host, port } = schemeOf(work, server);
  let start = `${scheme}://${showPlace(host, port ?? (scheme === 'https' ? 443 : 80))}/${encoded(path)}`;
  return {
    kind: 'web',
    async ask({ method, path: rest, headers, body }: Asked) {
      const reply = await new Exchange(work).send(
        start + rest,
        {
          method,
          headers: { accept: '*/*', 'user-agent': 'git/2 (Labstead)', ...loginOf(server), ...headers },
          ...(body ? { body } : {}),
        },
        signal,
      );
      const [file = ''] = rest.split('?', 1);
      if (method === 'GET' && file === '/info/refs' && reply.status === 200 && reply.url.pathname.endsWith(file))
        start = `${reply.url.origin}${reply.url.pathname.slice(0, -file.length)}`;
      const type = reply.headers['content-type'];
      return { status: reply.status, body: reply.body, ...(type ? { type } : {}) };
    },
  };
}

const refusedBy = (words: string, where: string) => {
  const text = words
    .replace(/^(remote:|fatal:|error:)\s*/gim, '')
    .trim()
    .split('\n')
    .filter(Boolean)
    .slice(0, 2)
    .join(' ');
  if (
    /not (?:appear to be )?a git repository|invalid repo|not found|no such|does not exist|could not be found/i.test(
      words,
    )
  )
    return new HostError('missing', `${where}: ${text}`);
  if (/denied|unauthorized|not allowed|no permission|forbidden|read.only/i.test(words))
    return new HostError('denied', `${where}: ${text}`);
  return new HostError('service', `${where}: ${text || 'the repository cannot be opened'}`);
};

const lineRemote = (work: Work, path: string, signal: AbortSignal): Remote => ({
  kind: 'line',
  async open(service: Service): Promise<Duplex> {
    const { scheme, host, port } = schemeOf(work);
    const where = showPlace(host, port ?? (scheme === 'git' ? 9418 : 22));
    if (scheme === 'git') {
      const line = await dial({ host, port: port ?? 9418, anywhere: true }, signal);
      const first = `${service} /${plain(path)}\0host=${host}\0`;
      line.write(`${(Buffer.byteLength(first) + 4).toString(16).padStart(4, '0')}${first}`);
      return line;
    }
    const channel = await work.state.ssh.exec(`${service} ${quote(plain(path))}`, signal);
    let words = '';
    channel.stderr.on('data', (chunk: Buffer) => {
      words = (words + chunk.toString()).slice(0, FIRST_WORDS);
    });
    return new Promise((resolve, reject) => {
      const ready = () => {
        if (channel.readableLength === 0) return void channel.read();
        channel.off('readable', ready).off('close', closed);
        resolve(channel);
      };
      const closed = () => {
        channel.off('readable', ready);
        reject(refusedBy(words, where));
      };
      channel.on('readable', ready).on('close', closed);
    });
  },
});

export const remoteAt = (work: Work, path: string, signal: AbortSignal, server?: RepoServer): Remote =>
  ['http', 'https'].includes(schemeOf(work, server).scheme)
    ? webRemote(work, path, signal, server)
    : lineRemote(work, path, signal);

export const waysTo = (work: Work, path: string, server?: RepoServer): string[] => {
  const clean = path.replace(/^\/+|\/+$/g, '');
  if (!clean || /(^|\/)\.\.?(\/|$)|[\0\n\r]/.test(plain(clean)))
    throw new HostError('input', 'This is not a repository');
  if (server) {
    if (!['http', 'https'].includes(schemeOf(work, server).scheme))
      throw new HostError('input', 'Another server is only possible over HTTPS');
    return [clean];
  }
  const bare = clean.replace(/\.git$/, '');
  return schemeOf(work).scheme === 'ssh' ? [`/${clean}`, clean] : [...new Set([`${bare}.git`, bare])];
};
