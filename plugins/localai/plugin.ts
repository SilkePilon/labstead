import { defineHome } from '../_models/home.ts';

interface Model {
  id: string;
  capabilities?: string[];
  context_size?: number;
  loaded?: boolean;
}

const sure = ({ capabilities = [], loaded }: Model) =>
  Number(capabilities.includes('tools')) * 2 + Number(Boolean(loaded));

export default defineHome({
  id: 'localai',
  name: 'LocalAI',
  what: 'AI models on own hardware',
  logo: 'localai',
  popular: 6,
  finds: {
    images: ['go-skynet/local-ai', 'localai/localai', 'mudler/localai'],
    charts: ['local-ai', 'localai'],
    port: 8080,
    path: '/app',
    probe: { path: '/app', contains: '<title>LocalAI' },
    unlock: [
      { field: 'key', env: 'LOCALAI_API_KEY', pattern: '^([^,]+)' },
      { field: 'key', env: 'API_KEY', pattern: '^([^,]+)' },
    ],
  },
  example: 'http://192.0.2.10:8080',
  key: { what: 'Only when LocalAI was started with one' },
  guide: {
    get: 'Set up LocalAI',
    steps: [
      'Open LocalAI and install a model that can use tools',
      'Set the context of the model to 16,000 tokens or more',
      'Enter the address, and the key when LocalAI has one',
    ],
    docs: 'https://localai.io/docs/start/install/containers/',
  },
  api: { effort: 'none' },
  none: 'LocalAI has no model for chats. Install one in LocalAI first',
  models: async (lab) => {
    const { data = [] } = await lab.get<{ data?: Model[] }>('/v1/models/capabilities');
    return data
      .filter(({ capabilities = [] }) => capabilities.includes('chat'))
      .sort((a, b) => sure(b) - sure(a))
      .map(({ id, context_size: context }) => ({ id, ...(context ? { context } : {}) }));
  },
  version: async (lab) => (await lab.get<{ version?: string }>('/version')).version?.split(' ')[0]?.replace(/^v/, ''),
});
