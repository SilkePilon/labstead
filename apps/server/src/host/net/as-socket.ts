import type { Duplex } from 'node:stream';

const nothing = () => {};

export function asSocket<S extends Duplex>(stream: S): S {
  let timer: NodeJS.Timeout | undefined;
  stream.once('close', () => clearTimeout(timer));
  return Object.assign(stream, {
    setKeepAlive: nothing,
    setNoDelay: nothing,
    ref: nothing,
    unref: nothing,
    setTimeout(after: number) {
      clearTimeout(timer);
      if (after > 0) timer = setTimeout(() => stream.emit('timeout'), after).unref();
      return stream;
    },
    destroySoon() {
      if (stream.writableFinished) stream.destroy();
      else stream.end(() => stream.destroy());
    },
  });
}
