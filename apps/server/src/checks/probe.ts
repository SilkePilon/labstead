import { request as plain } from 'node:http';
import { request as secure } from 'node:https';
import { connect, isIP } from 'node:net';
import { product } from '../product.ts';

export type Way = 'http' | 'https' | 'tcp';
export interface Target {
  way: Way;
  host: string;
  port: number;
  path: string;
}
export interface Answer {
  ok: boolean;
  time: number;
  status?: number;
  problem?: string;
}
const LONGEST = 10_000;
const agentName = `${product.name}/${product.version}`;

export const NO_NAME = 'Name not found';
const spoken: Record<string, string> = {
  ECONNREFUSED: 'Connection refused',
  ECONNRESET: 'Connection closed',
  EHOSTUNREACH: 'Host unreachable',
  ENETUNREACH: 'Network unreachable',
  ENOTFOUND: NO_NAME,
  EAI_AGAIN: NO_NAME,
  ETIMEDOUT: 'No answer',
};
const problemOf = (error: NodeJS.ErrnoException) => {
  const inner = error instanceof AggregateError ? (error.errors[0] as NodeJS.ErrnoException | undefined) : error;
  return (
    spoken[inner?.code ?? ''] ?? (inner?.code?.startsWith('HPE_') ? 'No HTTP answer' : (inner?.message ?? 'No answer'))
  );
};

const web = (target: Target, longest: number, done: (answer: Answer) => void) => {
  const from = performance.now();
  const call = (target.way === 'https' ? secure : plain)({
    ...{
      host: target.host,
      port: target.port,
      path: target.path,
      agent: false,
      rejectUnauthorized: false,
      maxHeaderSize: 65_536,
    },
    ...(target.way === 'https' && !isIP(target.host) && { servername: target.host }),
    headers: { 'user-agent': agentName, accept: '*/*' },
  });
  call.setTimeout(longest, () => call.destroy(Object.assign(new Error('No answer'), { code: 'ETIMEDOUT' })));
  call.on('response', (answer) => {
    const status = answer.statusCode ?? 0;
    const ok = status > 0 && status < 500;
    done({ ok, time: performance.now() - from, status, ...(!ok && { problem: `HTTP ${status}` }) });
    call.destroy();
  });
  call.on('error', (error) => done({ ok: false, time: performance.now() - from, problem: problemOf(error) }));
  call.end();
  return call;
};
const open = ({ host, port }: Target, longest: number, done: (answer: Answer) => void) => {
  const from = performance.now();
  const socket = connect({ host, port });
  socket.setTimeout(longest, () => socket.destroy(Object.assign(new Error('No answer'), { code: 'ETIMEDOUT' })));
  socket.on('connect', () => {
    done({ ok: true, time: performance.now() - from });
    socket.destroy();
  });
  socket.on('error', (error) => done({ ok: false, time: performance.now() - from, problem: problemOf(error) }));
  return socket;
};

export const probe = (target: Target, longest = LONGEST) =>
  new Promise<Answer>((resolve) => {
    const from = performance.now();
    const finish = (answer: Answer) => {
      clearTimeout(limit);
      resolve(answer);
    };
    const running = target.way === 'tcp' ? open(target, longest, finish) : web(target, longest, finish);
    const limit = setTimeout(() => {
      resolve({ ok: false, time: performance.now() - from, problem: 'No answer' });
      running.destroy();
    }, longest + 500);
  });
export type Probe = typeof probe;
