import type { CallInput, CallName, CallOutput, Trouble } from '@labstead/protocol';
import { at } from './base';

export class CallFault extends Error {
  status: number;
  code: string;
  fields: Record<string, string>;
  constructor(status: number, { message, code = '', fields = {} }: Partial<Trouble>) {
    super(message || (general[status] ?? 'The server could not do this'));
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}
const general: Record<number, string> = {
  0: 'No connection to the server',
  401: 'Signed out',
  403: 'No permission',
  404: 'Not found',
  429: 'Too many requests',
};

let whenSignedOut = () => {};
export const onSignedOut = (run: () => void) => void (whenSignedOut = run);
export const signedOut = () => whenSignedOut();

export async function ask<T>(path: string, body?: unknown, method = 'POST'): Promise<T> {
  const answer = await fetch(at(path), {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => {
    throw new CallFault(0, {});
  });
  const text = await answer.text();
  let result: unknown;
  try {
    result = text ? JSON.parse(text) : undefined;
  } catch {
    result = undefined;
  }
  if (answer.ok) return result as T;
  if (answer.status === 401 && !path.startsWith('/api/auth/')) signedOut();
  throw new CallFault(answer.status, result && typeof result === 'object' ? (result as Partial<Trouble>) : {});
}

export const run = <N extends CallName>(name: N, input: CallInput<N>) => ask<CallOutput<N>>(`/api/call/${name}`, input);
export const faultOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
