import { address, HostError, type LabOf, secret, text } from '@labstead/sdk';
import type { Row } from '../../_arr/api.ts';

export const fields = {
  address: address({ optional: false, label: 'Address', example: 'https://192.0.2.1' }),
  user: text({ optional: false, label: 'User name', default: 'labstead' }),
  password: secret({ optional: false, label: 'Password' }),
};
export type WrtLab = LabOf<typeof fields, Record<never, never>>;
export type Call = [object: string, method: string, input?: Row];

const NOBODY = '0'.repeat(32);
const OLD_SESSION = -32_002;
const DENIED = 6;
const LIFE = 4 * 60_000;
let session: { id: string; until: number } | undefined;

const body = (id: string, [object, method, input = {}]: Call, number = 0) => ({
  ...{ jsonrpc: '2.0', id: number, method: 'call' },
  params: [id, object, method, input],
});
async function send<T>(lab: WrtLab, content: unknown): Promise<T> {
  const answer = await lab.post<T>('/ubus', content).catch((error: unknown) => {
    if (error instanceof HostError && error.code === 'missing')
      throw new HostError('missing', 'The package uhttpd-mod-ubus is not installed. It comes with LuCI');
    throw error;
  });
  if (typeof answer !== 'object' || answer === null) throw new Error('There is no OpenWrt at this address');
  return answer;
}

async function signIn(lab: WrtLab): Promise<string> {
  if (session && session.until > Date.now()) return session.id;
  const input = { username: lab.config.user, password: lab.secret('password'), timeout: 600 };
  const answer = await send<Row>(lab, body(NOBODY, ['session', 'login', input]));
  const [code, made] = (answer.result ?? []) as [number, Row?];
  if (code === DENIED) throw new HostError('login');
  if (!made?.ubus_rpc_session) throw new Error('There is no OpenWrt at this address');
  session = { id: made.ubus_rpc_session, until: Date.now() + LIFE };
  return session.id;
}

export async function ask(lab: WrtLab, calls: Call[], isAgain = false): Promise<(Row | undefined)[]> {
  const id = await signIn(lab);
  const answers = await send<Row[]>(
    lab,
    calls.map((call, index) => body(id, call, index)),
  );
  if (!Array.isArray(answers)) throw new Error('This version is too old, 21.02 or newer is needed');
  const isStale = answers.length > 0 && answers.every(({ error }) => error?.code === OLD_SESSION);
  if (isStale) {
    session = undefined;
    if (!isAgain) return ask(lab, calls, true);
    throw new HostError('denied', 'This user has no rights. Check the access list on the router');
  }
  const found = new Map(answers.map((one) => [one.id, one]));
  return calls.map((_, index) => {
    const [code, value] = (found.get(index)?.result ?? []) as [number?, Row?];
    return code === 0 ? (value ?? {}) : undefined;
  });
}
export async function command(lab: WrtLab, call: Call): Promise<void> {
  const [done] = await ask(lab, [call]);
  if (!done) throw new HostError('denied', 'The access list of this user does not allow this');
}
