import type { Item } from '@labstead/sdk';
import type { Actor, Core } from '../../core.ts';
import { messageOf, Problem } from '../../problem.ts';
import type { Part } from '../apps/rules.ts';
import type { Container, FileWish, Inputs, Tool } from '../importers/types.ts';
import type { InsideReader } from '../inside.ts';
import { inTurn } from '../work.ts';

const MOST_ROUNDS = 5;
const MOST_FILES = 100;
const packed = /^base64:/;

export const readUploads = (files: Record<string, string>): Record<string, Uint8Array> =>
  Object.fromEntries(
    Object.entries(files).map(([name, text]) => [
      name,
      packed.test(text) ? Buffer.from(text.replace(packed, ''), 'base64') : new TextEncoder().encode(text),
    ]),
  );

export const createGather = (core: Core, inside: InsideReader) => {
  async function containers(actor: Actor): Promise<Container[]> {
    const parts = (core.items.all('part') as Item[]).filter((part) => inside.canLook(part));
    const seen = await inTurn(parts, 6, async (part) => {
      const found = await inside.look(part, actor).catch(() => ({ labels: {}, variables: {} }));
      return { name: part.name, ...found };
    });
    return seen;
  }

  async function fromPart(tool: Tool, part: Part, actor: Actor): Promise<Inputs> {
    const { variables } = await inside.look(part, actor).catch(() => ({ variables: {} }));
    const inputs: Inputs = { files: {}, variables };
    const faults: string[] = [];
    const open = async (path: string) => {
      try {
        return await inside.file(part, path, actor);
      } catch (error) {
        faults.push(messageOf(error));
        return undefined;
      }
    };
    const fetchWish = async ({ name, paths, beside = [], optional }: FileWish) => {
      for (const path of paths) {
        const extra = await Promise.all(beside.map(async (end) => [name + end, await open(path + end)] as const));
        const data = await open(path);
        if (!data) continue;
        inputs.files[name] = data;
        for (const [key, value] of extra) if (value) inputs.files[key] = value;
        return;
      }
      if (!optional)
        throw new Problem(422, 'file', `${name} of ${part.name} cannot be read. ${faults.at(-1) ?? ''}`.trim());
    };
    for (const wish of tool.files) await fetchWish(wish);
    for (let round = 0; tool.more && round < MOST_ROUNDS; round++) {
      const wanted = tool
        .more(inputs)
        .filter((path) => !(path in inputs.files))
        .slice(0, MOST_FILES);
      if (wanted.length === 0) break;
      const before = Object.keys(inputs.files).length;
      for (const path of wanted) {
        const data = await open(path);
        if (data) inputs.files[path] = data;
      }
      if (Object.keys(inputs.files).length === before) break;
    }
    return inputs;
  }
  return {
    containers,
    async inputs(
      tool: Tool,
      part: Part | undefined,
      files: Record<string, string> | undefined,
      actor: Actor,
    ): Promise<Inputs> {
      if (files && Object.keys(files).length) return { files: readUploads(files), variables: {} };
      if (!part && tool.files.some(({ optional }) => !optional))
        throw new Problem(422, 'file', `Select the files of ${tool.name}`);
      const inputs = part ? await fromPart(tool, part, actor) : { files: {}, variables: {} };
      return tool.files.length && tool.id !== 'diun' ? inputs : { ...inputs, containers: await containers(actor) };
    },
  };
};
export type Gather = ReturnType<typeof createGather>;
