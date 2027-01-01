import { HostError } from '@labstead/sdk';
import type { NasLab } from './options.ts';

const DEVICE = 'device';
const DEVICE_NAME = 'Labstead';
const NEWEST_LOGIN = 7;
const DEVICE_LOGIN = 6;
const ENTRY = '/webapi/entry.cgi';

interface Reply<T> {
  success: boolean;
  data?: T;
  error?: { code: number; errors?: unknown };
}
interface Api {
  path: string;
  minVersion: number;
  maxVersion: number;
}
interface Entry {
  sid: string;
  did?: string;
  device_id?: string;
}

export class DsmError extends HostError {
  readonly number: number;

  constructor(code: ConstructorParameters<typeof HostError>[0], text: string, number: number) {
    super(code, text);
    this.number = number;
  }
}

const refusals: Record<number, string> = {
  400: 'The user or the password is wrong',
  401: 'This account is turned off',
  402: 'This account may not sign in to DSM',
  403: 'Enter a two-step code, this account asks for one',
  404: 'The two-step code is wrong or too old',
  406: 'DSM wants two-step sign-in to be set up for this account first',
  407: 'DSM blocks this address after too many wrong sign-ins',
  408: 'The password has expired',
  409: 'The password has expired',
  410: 'The password has to be changed in DSM first',
};
const endedSessions = [106, 107, 119];
const missing = [102, 103, 104];
const NOT_ALLOWED = 105;

function explain(api: string, method: string, number: number): DsmError {
  if (number === NOT_ALLOWED)
    return new DsmError('denied', 'Only an account in the group administrators may do this', number);
  if (missing.includes(number)) return new DsmError('missing', `This version of DSM does not have ${api}`, number);
  return new DsmError('service', `DSM answers error ${number} to ${api} ${method}`, number);
}

let known: Record<string, Api> | undefined;
export async function readApis(lab: NasLab): Promise<Record<string, Api>> {
  if (known) return known;
  const query = { api: 'SYNO.API.Info', version: 1, method: 'query', query: 'all' };
  const answer = await lab.get<Reply<Record<string, Api>>>('/webapi/query.cgi', { query });
  if (!answer?.data?.['SYNO.API.Auth']) throw new HostError('answer', 'There is no Synology DSM at this address');
  known = answer.data;
  return known;
}

async function signIn(lab: NasLab): Promise<string> {
  const { path, maxVersion } = (await readApis(lab))['SYNO.API.Auth']!;
  const version = Math.min(maxVersion, NEWEST_LOGIN);
  const device = await lab.keep.get<string>(DEVICE);
  const code = device ? undefined : lab.config.code?.replace(/\s/g, '');
  const form: Record<string, string | number> = {
    api: 'SYNO.API.Auth',
    version,
    method: 'login',
    account: lab.config.user,
    passwd: lab.secret('password'),
    format: 'sid',
  };
  if (version >= DEVICE_LOGIN) form.device_name = DEVICE_NAME;
  if (device) form.device_id = device;
  if (code) Object.assign(form, { otp_code: code, enable_device_token: 'yes' });
  const answer = await lab.post<Reply<Entry>>(`/webapi/${path}`, undefined, { form });
  if (!answer?.data?.sid) {
    const number = answer?.error?.code ?? 0;
    if (number === 403 && device) await lab.keep.delete(DEVICE);
    throw new DsmError(
      number === 407 ? 'denied' : 'login',
      refusals[number] ?? `DSM refuses the sign-in (${number})`,
      number,
    );
  }
  const given = answer.data.device_id ?? answer.data.did;
  if (given && code) await lab.keep.set(DEVICE, given);
  return answer.data.sid;
}

let sid: string | undefined;
let arriving: Promise<string> | undefined;
async function session(lab: NasLab): Promise<string> {
  if (sid) return sid;
  arriving ??= signIn(lab).finally(() => {
    arriving = undefined;
  });
  sid = await arriving;
  return sid;
}

export type Values = Record<string, unknown>;

export async function dsm<T>(
  lab: NasLab,
  api: string,
  method: string,
  { version = 1, timeout, ...values }: Values & { version?: number; timeout?: string } = {},
): Promise<T> {
  const form = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, JSON.stringify(value)]));
  for (let round = 1; ; round++) {
    const _sid = await session(lab);
    const answer = await lab.post<Reply<T>>(ENTRY, undefined, {
      form: { api, version, method, ...form, _sid },
      ...(timeout ? { timeout } : {}),
    });
    if (answer?.success) return answer.data as T;
    const number = answer?.error?.code;
    if (number === undefined) throw new HostError('answer', 'DSM sends an answer that is not complete');
    if (!endedSessions.includes(number) || round > 1) throw explain(api, method, number);
    if (sid === _sid) sid = undefined;
  }
}

export async function maybe<T>(asked: Promise<T>): Promise<T | undefined> {
  try {
    return await asked;
  } catch (error) {
    if (error instanceof DsmError) return undefined;
    throw error;
  }
}
