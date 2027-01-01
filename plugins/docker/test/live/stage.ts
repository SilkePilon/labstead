import { fileURLToPath } from 'node:url';
import { createBuilder } from '@labstead/kit/build';
import { type TryOptions, tryPlugin } from '@labstead/kit/try';

export const address = process.env.DOCKER_LAB ?? 'tcp://127.0.0.1:22375';

export async function openLive(options: Partial<TryOptions> = {}) {
  const builder = createBuilder();
  const built = await builder.build(fileURLToPath(new URL('../..', import.meta.url)));
  await builder.close();
  const onStep = process.env.DOCKER_LAB_STEPS
    ? (text: string) => console.log(new Date().toISOString().slice(14, 23), text)
    : undefined;
  return tryPlugin({ built, fields: { address }, ...(onStep ? { onStep } : {}), ...options });
}
