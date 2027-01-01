import { definePlugin } from '@labstead/sdk';

const LEAST_CONTEXT = 12_000;
interface Model {
  name: string;
  size: number;
  capabilities?: string[];
}
const usable = ({ capabilities }: Model) => capabilities?.includes('tools') ?? true;
const SMALL = 3_000_000_000;

export default definePlugin({
  id: 'ollama',
  name: 'Ollama',
  what: 'AI models on own hardware',
  about: 'Answers questions with a model on a machine at home. No data leaves the network.',
  group: 'Assistant',
  popular: 36,
  logo: 'ollama',
  finds: {
    images: ['ollama/ollama'],
    charts: ['ollama'],
    port: 11434,
    probe: { path: '/', contains: 'Ollama is running' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:11434' },
      key: {
        type: 'secret',
        label: 'Access token',
        optional: true,
        what: 'Only when a proxy in front of it asks for one',
      },
    },
    headers: { Authorization: 'Bearer {key}' },
    guide: {
      get: 'Set up Ollama',
      steps: [
        'Set *OLLAMA_HOST* to `0.0.0.0`, so other machines can reach it',
        'Set *OLLAMA_CONTEXT_LENGTH* to `16384`. The usual 4,096 is too short',
        'Get a model that can use tools, then enter the address',
      ],
      commands: [
        { label: 'Get a model', text: 'ollama pull qwen3.5:9b', what: '6.6 GB, for a graphics card with 8 GB or more' },
      ],
      access: 'AI requests',
      why: 'No key needed',
      docs: 'https://docs.ollama.com/faq',
    },
    test: async (lab) => {
      const { version } = await lab.get<{ version: string }>('/api/version');
      const { models } = await lab.get<{ models: Model[] }>('/api/tags');
      if (!models.length) throw new Error('Ollama has no models yet. Get one with: ollama pull qwen3.5:9b');
      const ready = models.filter(usable);
      if (!ready.length) throw new Error('None of the models can use tools. Get one with: ollama pull qwen3.5:9b');
      const { serving_context_length: context } = await lab.post<{ serving_context_length?: number }>('/api/show', {
        model: ready[0]!.name,
      });
      const short = context !== undefined && context < LEAST_CONTEXT;
      return {
        name: 'Ollama',
        version,
        about: short
          ? `Set OLLAMA_CONTEXT_LENGTH to 16384, now it is ${context}`
          : `${ready.length} ${ready.length === 1 ? 'model' : 'models'}`,
      };
    },
  },
  assistant: {
    api: 'openai-compatible',
    models: 'list',
    effort: 'none',
    list: async (lab) => {
      const { models } = await lab.get<{ models: Model[] }>('/api/tags');
      return models
        .filter(usable)
        .sort((a, b) => b.size - a.size)
        .map(({ name, size }) => ({ id: name, name, for: size < SMALL ? ('fast' as const) : ('chat' as const) }));
    },
  },
});
