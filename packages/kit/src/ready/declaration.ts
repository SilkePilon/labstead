import type { Boxes } from '@labstead/sandbox';
import type { Plugin } from '@labstead/sdk';
import { KitError } from '../error.ts';

export async function readDeclaration(boxes: Boxes, id: string, code: string, map?: string): Promise<Plugin> {
  const box = await boxes
    .open({ plugin: id, code, ...(map === undefined ? {} : { sourceMap: map }) })
    .catch((cause: unknown) => {
      const reason = cause instanceof Error ? (cause.stack ?? cause.message) : String(cause);
      throw new KitError(`${id} does not start\n${reason}`, undefined, { cause });
    });
  const declared = box.manifest as unknown as Plugin;
  box.close();
  if (typeof declared.id !== 'string')
    throw new KitError(`${id} has no id`, 'Export definePlugin({ id, name, ... }) as default');
  return declared;
}
