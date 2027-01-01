import { definePlugin, HttpError } from '@labstead/sdk';

interface Model {
  type: string;
  key: string;
  display_name?: string;
  size_bytes: number;
  loaded_instances?: unknown[];
  capabilities?: { trained_for_tool_use?: boolean };
}
const usable = ({ type, capabilities }: Model) => type === 'llm' && capabilities?.trained_for_tool_use !== false;
const SMALL = 3_000_000_000;

export default definePlugin({
  id: 'lmstudio',
  name: 'LM Studio',
  what: 'AI models on a PC',
  about: 'Answers questions with a model in LM Studio. No data leaves the network.',
  group: 'Assistant',
  popular: 16,
  logo: 'lmstudio',
  finds: {
    port: 1234,
    probe: { path: '/api/v1/models', contains: '"display_name"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:1234' },
      key: { type: 'secret', label: 'API token', optional: true, what: 'Only when authentication is on' },
    },
    headers: { Authorization: 'Bearer {key}' },
    guide: {
      get: 'Set up the server',
      steps: [
        'Open *Developer* in LM Studio and start the server',
        'Turn on *Serve on Local Network* in *Server Settings*',
        'Load a model that can use tools, with a context of 16,000 tokens or more',
      ],
      access: 'AI requests',
      why: 'No key needed, unless authentication is on',
      docs: 'https://lmstudio.ai/docs/developer/core/server/serve-on-network',
    },
    test: async (lab) => {
      const { models } = await lab.get<{ models: Model[] }>('/api/v1/models').catch((error: unknown) => {
        if (error instanceof HttpError && error.status === 404) throw new Error('LM Studio 0.4 or newer is required');
        throw error;
      });
      const count = models.filter(usable).length;
      if (!count) throw new Error('LM Studio has no model that can use tools');
      return { name: 'LM Studio', about: `${count} ${count === 1 ? 'model' : 'models'}` };
    },
  },
  assistant: {
    api: 'openai-compatible',
    models: 'list',
    list: async (lab) => {
      const { models } = await lab.get<{ models: Model[] }>('/api/v1/models');
      const ready = (model: Model) => Number(Boolean(model.loaded_instances?.length));
      return models
        .filter(usable)
        .sort((a, b) => ready(b) - ready(a) || b.size_bytes - a.size_bytes)
        .map(({ key, display_name: name, size_bytes: size }) => ({
          id: key,
          name: name ?? key,
          for: size < SMALL ? ('fast' as const) : ('chat' as const),
        }));
    },
  },
});
