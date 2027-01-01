import type { Writable } from 'node:stream';

const drained = (target: Writable) =>
  new Promise<void>((resolve) => {
    const go = () => {
      target.off('drain', go).off('close', go);
      resolve();
    };
    target.on('drain', go).on('close', go);
  });

export async function pump(
  source: AsyncIterable<unknown>,
  target: Writable,
  change: (part: unknown) => Uint8Array | undefined | Promise<Uint8Array | undefined>,
): Promise<void> {
  const reading = source[Symbol.asyncIterator]();
  const stop = () => void reading.return?.();
  target.on('close', stop);
  try {
    for (;;) {
      const step = await reading.next();
      if (step.done) break;
      const changed = change(step.value);
      const data = changed instanceof Promise ? await changed : changed;
      if (data === undefined || target.destroyed || target.writableEnded) continue;
      if (!target.write(data)) await drained(target);
    }
    if (!target.destroyed && !target.writableEnded) target.end();
  } catch {
    target.destroy();
  } finally {
    target.off('close', stop);
  }
}

export const asBytes = (data: unknown): Uint8Array => {
  if (data instanceof Uint8Array) return data;
  return Buffer.from(typeof data === 'string' ? data : (JSON.stringify(data) ?? ''));
};
