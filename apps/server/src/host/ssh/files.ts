import { HostError } from '@labstead/sdk/runtime';
import type { SFTPWrapper } from 'ssh2';
import { LARGEST_ANSWER } from '../limits.ts';
import { startCommand } from './command.ts';
import type { SshLine } from './line.ts';
import { quotePath } from './quote.ts';

const NO_FILE = 2;
const NO_RIGHT = 3;

const missing = (path: string) => new HostError('missing', `${path} does not exist`);
const denied = (path: string) => new HostError('denied', `There is no permission for ${path}`);
const tooLarge = (path: string) => new HostError('large', `${path} is larger than ${LARGEST_ANSWER / 2 ** 20} MB`);

function explain(error: unknown, path: string): HostError {
  if (error instanceof HostError) return error;
  const { code, message } = error as { code?: number; message?: string };
  if (code === NO_FILE) return missing(path);
  if (code === NO_RIGHT) return denied(path);
  return new HostError('service', `${path}: ${message ?? 'the file cannot be used'}`);
}

async function openSftp(line: SshLine, signal: AbortSignal): Promise<SFTPWrapper | undefined> {
  if (line.withoutSftp) return undefined;
  try {
    return await line.session<SFTPWrapper>((client, done) => client.sftp(done), signal);
  } catch (error) {
    if (signal.aborted || error instanceof HostError) throw error;
    line.withoutSftp = true;
    return undefined;
  }
}

const atHome = (path: string) => (path === '~' ? '.' : path.replace(/^~\//, ''));

async function throughShell(
  line: SshLine,
  command: string,
  path: string,
  signal: AbortSignal,
  input?: Uint8Array,
): Promise<Buffer> {
  const out: Buffer[] = [];
  let said = '';
  let size = 0;
  const options = input ? { input: Buffer.from(input) } : {};
  const running = await startCommand(line, command, options, signal, {
    out: (data) => {
      size += data.length;
      if (size <= LARGEST_ANSWER) out.push(data);
      else running.channel.destroy();
    },
    err: (data) => {
      said += data;
    },
  });
  const code = await running.ended;
  if (size > LARGEST_ANSWER) throw tooLarge(path);
  if (code === 0) return Buffer.concat(out);
  if (/no such file|not found|nonexistent/i.test(said)) throw missing(path);
  if (/permission denied/i.test(said)) throw denied(path);
  throw new HostError('service', `${path}: ${said.trim().slice(0, 300) || 'the file cannot be used'}`);
}

export async function readFile(line: SshLine, path: string, signal: AbortSignal): Promise<Buffer> {
  const sftp = await openSftp(line, signal);
  if (!sftp) return throughShell(line, `cat ${quotePath(path)}`, path, signal);
  const where = atHome(path);
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      sftp.on('close', () => reject(new HostError('connect', `${line.name}: the connection was closed`)));
      sftp.stat(where, (problem, stats) => {
        if (problem) return reject(problem);
        if (stats.size > LARGEST_ANSWER) return reject(tooLarge(path));
        sftp.readFile(where, (error, data) => (error ? reject(error) : resolve(data)));
      });
    });
  } catch (error) {
    throw explain(error, path);
  } finally {
    sftp.end();
  }
}

export async function writeFile(line: SshLine, path: string, data: Uint8Array, signal: AbortSignal): Promise<void> {
  const sftp = await openSftp(line, signal);
  if (!sftp) {
    await throughShell(line, `cat > ${quotePath(path)}`, path, signal, data);
    return;
  }
  try {
    await new Promise<void>((resolve, reject) => {
      sftp.on('close', () => reject(new HostError('connect', `${line.name}: the connection was closed`)));
      sftp.writeFile(atHome(path), Buffer.from(data), (error) => (error ? reject(error) : resolve()));
    });
  } catch (error) {
    throw explain(error, path);
  } finally {
    sftp.end();
  }
}
