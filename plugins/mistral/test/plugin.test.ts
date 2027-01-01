import { checkService } from '../../_models/test/service.ts';

const can = (completion_chat: boolean, function_calling: boolean) => ({ completion_chat, function_calling });

checkService({
  id: 'mistral',
  name: 'Mistral',
  list: 'https://api.mistral.ai/v1/models',
  chat: 'https://api.mistral.ai/v1/chat/completions',
  models: {
    object: 'list',
    data: [
      { id: 'mistral-large-4', created: 1791158400, capabilities: can(true, true), aliases: ['mistral-large-latest'] },
      { id: 'mistral-large-latest', created: 1791158400, capabilities: can(true, true), aliases: ['mistral-large-4'] },
      { id: 'mistral-small-latest', created: 1773619200, capabilities: can(true, true), aliases: [] },
      { id: 'zai-glm-5-4', created: 1795392000, capabilities: can(true, true), aliases: [] },
      { id: 'mistral-next-1', created: 1798000000, capabilities: can(true, true), aliases: [] },
      { id: 'mistral-old-1', capabilities: can(true, true), deprecation: '2026-12-01T00:00:00Z' },
      { id: 'mistral-embed', capabilities: can(false, false), aliases: [] },
      { id: 'mistral-base-2', capabilities: can(true, false), aliases: [] },
    ],
  },
  offered: ['mistral-large-latest', 'mistral-next-1', 'zai-glm-5-4', 'mistral-small-latest'],
  asked: 'mistral-small-latest',
  prices: {
    'mistral-large-latest': { input: 0.7, output: 2.1, cached: 0.07, estimate: true },
    'mistral-next-1': undefined,
  },
});
