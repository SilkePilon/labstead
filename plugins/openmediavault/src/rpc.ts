import { HostError, HttpError } from '@labstead/sdk';
import type { NasLab } from './options.ts';

const PATH = '/rpc.php';
const NOT_HERE = 'There is no openmediavault at this address';

interface Reply<T> {
  response: T;
  error: { code: number; message: string } | null;
}
interface Entry {
  authenticated?: boolean;
  status?: string;
  permissions?: { role?: string };
}

const reasonOf = (text: string) => {
  try {
    return (JSON.parse(text) as Partial<Reply<unknown>>).error?.message;
  } catch {
    return undefined;
  }
};

export class RpcError extends HostError {}

function explain(error: unknown, service: string, method: string): unknown {
  if (!(error instanceof HttpError)) return error;
  const reason = reasonOf(error.text);
  if (reason === undefined)
    return error.code === 'missing' || error.code === 'answer' ? new HostError('answer', NOT_HERE) : error;
  if (/service '.*' not found|method '.*' (does not exist|not found)/i.test(reason))
    return new RpcError('missing', `This version does not have ${service}.${method}`);
  if (/invalid context|permission/i.test(reason))
    return new RpcError('denied', 'Only an administrator of openmediavault may do this');
  if (error.code === 'login') return error;
  const [, code, said = ''] = /with exit code '?(\d+)'?:?\s*([\s\S]*)/.exec(reason) ?? [];
  const text =
    code === undefined ? reason.split('\n')[0]! : [`Exit code ${code}`, said.trim()].filter(Boolean).join(': ');
  return new RpcError('service', text.slice(0, 300));
}

async function send<T>(lab: NasLab, service: string, method: string, params: unknown, timeout?: string): Promise<T> {
  const answer = await lab.post<Reply<T>>(
    PATH,
    { service, method, params, options: null },
    timeout ? { timeout } : undefined,
  );
  if (typeof answer !== 'object' || answer === null || !('response' in answer)) throw new HostError('answer', NOT_HERE);
  return answer.response;
}

export async function signIn(lab: NasLab) {
  const params = { username: lab.config.user, password: lab.secret('password') };
  const entry = await send<Entry>(lab, 'Session', 'login', params).catch((error: unknown) => {
    if (error instanceof HttpError && reasonOf(error.text) !== undefined) {
      if (error.status === 429)
        throw new HostError('limit', 'Too many wrong sign-ins. It works again in a few minutes');
      if (error.status < 500 || /username or password/i.test(error.text))
        throw new HostError('login', 'The user or the password is wrong');
    }
    throw explain(error, 'Session', 'login');
  });
  if (entry?.status === 'challengeRequired')
    throw new HostError('login', 'This account asks for a second step. Use an account without it');
  if (entry?.permissions?.role && entry.permissions.role !== 'admin')
    throw new HostError('denied', 'Add this account to the group openmediavault-admin');
  return {};
}

export const rpc = <T>(
  lab: NasLab,
  service: string,
  method: string,
  params: Record<string, unknown> | null = null,
  timeout?: string,
): Promise<T> =>
  send<T>(lab, service, method, params, timeout).catch((error: unknown) => {
    throw explain(error, service, method);
  });

const everything = { start: 0, limit: -1, sortfield: null, sortdir: null, search: null };
export const list = async <T>(lab: NasLab, service: string, method: string, more: object = {}): Promise<T[]> =>
  (await rpc<{ data: T[] }>(lab, service, method, { ...everything, ...more })).data;

export async function maybe<T>(asked: Promise<T>): Promise<T | undefined> {
  try {
    return await asked;
  } catch (error) {
    if (error instanceof RpcError) return undefined;
    throw error;
  }
}

interface Output {
  pos: number;
  output: string;
  running: boolean;
}

const isCounting = (line: string) => /^\(Reading database \.\.\.( \d+%)?$|^Progress: \[/.test(line.trim());

export async function follow(lab: NasLab, filename: string): Promise<void> {
  let rest = '';
  for (let pos = 0; ; ) {
    const part = await rpc<Output>(lab, 'Exec', 'getOutput', { filename, pos });
    pos = part.pos;
    const lines = (rest + part.output).split('\n');
    rest = lines.pop() ?? '';
    const said = lines.filter((line) => line.trim() && !isCounting(line));
    if (said.length > 0) lab.print(said.join('\n'));
    if (!part.running) break;
    await lab.sleep('1s');
  }
  if (rest.trim()) lab.print(rest);
}
