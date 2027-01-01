const decoder = new TextDecoder();
const encoder = new TextEncoder();

export const toText = (bytes: Uint8Array) => decoder.decode(bytes);
export const toBytes = (text: string | Uint8Array) => (typeof text === 'string' ? encoder.encode(text) : text);

export function join(chunks: Uint8Array[]): Uint8Array {
  if (chunks.length === 1) return chunks[0]!;
  const whole = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.byteLength, 0));
  let at = 0;
  for (const chunk of chunks) {
    whole.set(chunk, at);
    at += chunk.byteLength;
  }
  return whole;
}

const esc = String.fromCharCode(27);
const bell = String.fromCharCode(7);
const colors = new RegExp(`${esc}(?:\\[[0-9;?]*[ -/]*[@-~]|\\][^${bell}]*${bell}|[@-Z\\\\-_])`, 'g');
export const withoutColors = (text: string) => text.replace(colors, '');
