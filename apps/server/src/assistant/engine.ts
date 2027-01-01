import type { Task } from '@labstead/protocol';
import type { Core } from '../core.ts';
import { createChat } from './chat.ts';
import { createDrafts } from './draft.ts';
import { createDetective } from './investigate.ts';
import { createMender } from './mend.ts';
import { createModels } from './models.ts';
import type { OpenModel } from './providers.ts';
import type { Reports } from './reports.ts';
import { streamOf } from './run.ts';
import type { Talks } from './talks.ts';
import { createUsage } from './usage.ts';

export const createEngine = (
  core: Core,
  { talks, reports, open }: { talks: Talks; reports: Reports; open?: OpenModel },
) => {
  const models = createModels(core);
  const usage = createUsage(core);
  const tools = { models, usage, ...(open ? { open } : {}) };
  const chat = createChat(core, { ...tools, talks });
  const detective = createDetective(core, { ...tools, reports });
  return {
    models,
    usage,
    chat,
    detective,
    draft: createDrafts(core, tools),
    mend: createMender(core, tools),
    streamOf,
    modelList: async () =>
      (await models.all()).map(({ id, name, provider, logo, connection, for: role, local }) => ({
        id,
        name,
        provider,
        connection,
        for: role,
        local,
        ...(logo ? { logo } : {}),
      })),
    brainName: () =>
      models.pick(undefined, 'fast').then(
        (brain) => brain.provider,
        () => null,
      ),
    decided(task: Task) {
      chat.decided(task);
      detective.decided(task);
    },
    wake() {
      chat.wake();
      detective.wake();
    },
    close() {
      chat.close();
      detective.close();
    },
  };
};
