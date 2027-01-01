import { createServer } from 'node:net';
import { named } from './paths.ts';
import { waitFor } from './wait.ts';

function take(name: string): Promise<(() => void) | undefined> {
  return new Promise((done, fail) => {
    const server = createServer();
    server.once('error', (error: NodeJS.ErrnoException) =>
      error.code === 'EADDRINUSE' ? done(undefined) : fail(error),
    );
    server.listen(`\0${named(name)}-${process.getuid!()}`, () => done(() => server.close()));
  });
}

export async function withLock<T>(name: string, seconds: number, work: () => Promise<T>): Promise<T> {
  const release = await waitFor(`the lock ${name}`, seconds, () => take(name));
  try {
    return await work();
  } finally {
    release();
  }
}
