import { defineHome } from '../_models/home.ts';

interface Facts {
  result?: string;
  version?: string;
  llm?: boolean;
  jinja?: boolean;
}
const factsOf = (lab: { get: <T>(path: string) => Promise<T> }) => lab.get<Facts>('/api/extra/version');

export default defineHome({
  id: 'koboldcpp',
  name: 'KoboldCpp',
  what: 'AI models on a PC or server',
  logo: 'koboldcpp',
  popular: 3,
  finds: {
    images: ['koboldai/koboldcpp'],
    port: 5001,
    probe: { path: '/api/extra/version', contains: '"KoboldCpp"' },
  },
  example: 'http://192.0.2.10:5001',
  key: { label: 'Password', what: 'Only when KoboldCpp was started with one' },
  guide: {
    get: 'Set up KoboldCpp',
    steps: [
      'Load a model that can use tools',
      'Set *Context Size* to 16,000 or more',
      'Enter the address, and the password when there is one',
    ],
    docs: 'https://github.com/LostRuins/koboldcpp/wiki',
  },
  none: 'KoboldCpp has no text model loaded',
  models: async (lab) => {
    if ((await factsOf(lab)).llm === false) return [];
    const { data = [] } = await lab.get<{ data?: { id: string }[] }>('/v1/models');
    const { value } = await lab.get<{ value?: number }>('/api/extra/true_max_context_length');
    return data
      .filter(({ id }) => id !== 'inactive' && !/\.kcpps$/.test(id))
      .map(({ id }) => ({ id, ...(value ? { context: value } : {}) }));
  },
  version: async (lab) => (await factsOf(lab)).version,
});
