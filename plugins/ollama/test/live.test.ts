import { fileURLToPath } from 'node:url';
import { createBuilder } from '@labstead/kit/build';
import { tryPlugin } from '@labstead/kit/try';
import { expect, it } from 'vitest';

const address = process.env.OLLAMA_URL;

it.skipIf(!address)('connects to a real server', async () => {
  const builder = createBuilder();
  const built = await builder.build(fileURLToPath(new URL('..', import.meta.url)));
  const stage = await tryPlugin({ built, fields: { address: address! } });
  try {
    expect(await stage.test()).toMatchObject({ name: 'Ollama', version: expect.stringMatching(/^\d/) });
    expect(await stage.call(['assistant', 'list'], [])).toContainEqual(expect.objectContaining({ for: 'chat' }));
  } finally {
    await stage.close();
    await builder.close();
  }
});
