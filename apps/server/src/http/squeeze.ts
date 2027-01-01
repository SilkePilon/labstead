import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

const brotli = promisify(brotliCompress);
const zip = promisify(gzip);
const SMALLEST = 1024;
const text = /^(text\/|application\/(json|javascript|manifest\+json|xml)|image\/svg)/;

export const accepts = (request: Request, kind: 'br' | 'gzip') => {
  const header = request.headers.get('accept-encoding') ?? '';
  return header.split(',').some((part) => {
    const [name, quality] = part.trim().split(/\s*;\s*q=/);
    return name === kind && quality !== '0';
  });
};
export const squeeze = async (
  request: Request,
  body: Uint8Array | string,
  headers: Headers,
): Promise<Uint8Array<ArrayBuffer>> => {
  const bytes = (typeof body === 'string' ? Buffer.from(body) : body) as Uint8Array<ArrayBuffer>;
  headers.append('vary', 'Accept-Encoding');
  if (bytes.byteLength < SMALLEST || !text.test(headers.get('content-type') ?? '')) return bytes;
  const kind = accepts(request, 'br') ? 'br' : accepts(request, 'gzip') ? 'gzip' : null;
  if (!kind) return bytes;
  headers.set('content-encoding', kind);
  return kind === 'br'
    ? brotli(bytes, {
        params: { [constants.BROTLI_PARAM_QUALITY]: 4, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.byteLength },
      })
    : zip(bytes, { level: 6 });
};
