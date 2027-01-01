import type { Reply } from '@labstead/sdk';

const unsafeType = /html|svg|xml|javascript|ecmascript/i;
const refused = new Set([
  'set-cookie',
  'clear-site-data',
  'content-length',
  'transfer-encoding',
  'connection',
  'service-worker-allowed',
]);
const LARGEST = 2 ** 20;

export function asReply(value: unknown): Reply {
  if (value === null || typeof value !== 'object') return { status: 204 };
  const { status, json, text, headers } = value as Record<string, unknown>;
  const clean: Record<string, string> = {};
  for (const [name, content] of Object.entries(headers ?? {})) {
    const plain = name.toLowerCase();
    if (typeof content !== 'string' || refused.has(plain) || !/^[a-z0-9-]+$/.test(plain) || /[\r\n]/.test(content))
      continue;
    clean[plain] = plain === 'content-type' && unsafeType.test(content) ? 'text/plain' : content;
  }
  const number = Number(status);
  return {
    status: Number.isInteger(number) && number >= 200 && number < 600 ? number : 200,
    headers: clean,
    ...(json === undefined ? {} : { json }),
    ...(typeof text === 'string' ? { text: text.slice(0, LARGEST) } : {}),
  };
}
