import type { Reply } from '@labstead/sdk';
import type { Foundation } from '../foundation.ts';
import { Problem } from '../problem.ts';

const MOST = 1024 * 1024;
const plain = /^(text\/plain|application\/(json|[\w.-]+\+json)|application\/xml|text\/xml)\b/i;
const keep = /^(content-type|retry-after|x-[\w-]+)$/i;

const bodyOf = async (request: Request) => {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of request.body ?? []) {
    size += part.byteLength;
    if (size > MOST) throw new Problem(413, 'size', 'This is too large. The limit is 1 MB');
    parts.push(part);
  }
  return Buffer.concat(parts).toString('utf8');
};
const answerOf = ({ status = 200, json, text, headers = {} }: Reply) => {
  const out = new Headers(Object.entries(headers).filter(([name]) => keep.test(name)));
  if (json !== undefined) out.set('content-type', 'application/json; charset=utf-8');
  if (!plain.test(out.get('content-type') ?? '')) out.set('content-type', 'text/plain; charset=utf-8');
  out.set('content-security-policy', "default-src 'none'; sandbox");
  out.set('cache-control', 'no-store');
  const code =
    Number.isInteger(status) && status >= 200 && status <= 599 && ![204, 304].includes(status) ? status : 200;
  return new Response(json === undefined ? (text ?? '') : JSON.stringify(json), { status: code, headers: out });
};

export const receive = async (core: Foundation, request: Request, path: string): Promise<Response> => {
  const [, , token = '', ...rest] = path.split('/');
  if (!/^[\w-]{16,200}$/.test(token)) throw new Problem(404, 'path', 'This address does not exist');
  const { authorization, cookie, ...headers } = Object.fromEntries(request.headers);
  const reply = await core.plugins.receive(
    token,
    {
      method: request.method,
      path: `/${rest.join('/')}`,
      query: Object.fromEntries(new URL(request.url).searchParams),
      headers: authorization ? { ...headers, authorization } : headers,
      text: await bodyOf(request),
    },
    request.signal,
  );
  return answerOf(reply);
};
