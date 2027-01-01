import { fileURLToPath } from 'node:url';
import { createBuilder } from '@labstead/kit/build';
import { tryPlugin } from '@labstead/kit/try';
import type { Message } from '@labstead/sdk';

export async function openLive(folder: URL, fields: Record<string, string>) {
  const builder = createBuilder();
  const built = await builder.build(fileURLToPath(folder));
  await builder.close();
  const stage = await tryPlugin({ built, fields });
  return {
    stage,
    test: () => stage.test(),
    send: (message: Message) => stage.call(['notifier', 'send'], [message]),
    [Symbol.asyncDispose]: () => stage.close(),
  };
}
