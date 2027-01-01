import { definePlugin, HttpError, number } from '@labstead/sdk';

const HOST = 'https://generativelanguage.googleapis.com/v1beta';
interface Model {
  name: string;
  supportedGenerationMethods?: string[];
}
const other = /image|tts|audio|live|embedding|robotics|computer|transcribe|translate|gemma/;
export const cheapest = (models: Model[]) => {
  const fit = models.filter(
    ({ name, supportedGenerationMethods }) =>
      supportedGenerationMethods?.includes('generateContent') && /gemini/.test(name) && !other.test(name),
  );
  return (fit.find(({ name }) => /lite/.test(name)) ?? fit.find(({ name }) => /flash/.test(name)) ?? fit[0])?.name;
};
const clear = (error: unknown) =>
  error instanceof HttpError && error.status === 400 && /API_KEY_INVALID|API key/i.test(error.text)
    ? new HttpError(401, 'The API key is not valid')
    : error;

export default definePlugin({
  id: 'gemini',
  name: 'Gemini',
  what: 'AI assistant by Google',
  about: 'Answers questions, investigates outages and makes widgets within its permissions.',
  group: 'Assistant',
  popular: 28,
  logo: 'google-gemini',
  reach: ['generativelanguage.googleapis.com'],
  connect: {
    fields: { key: { type: 'secret', label: 'API key' } },
    headers: { 'x-goog-api-key': '{key}' },
    guide: {
      get: 'Get API key',
      steps: ['Open *API keys* in Google AI Studio', 'Select *Create API key*', 'Copy the key'],
      access: 'AI requests',
      why: 'Google may use questions of the free tier to improve its products',
      open: { label: 'Open AI Studio', url: 'https://aistudio.google.com/api-keys' },
      docs: 'https://ai.google.dev/gemini-api/docs/api-key',
    },
    test: async (lab) => {
      try {
        const { models } = await lab.get<{ models: Model[] }>(`${HOST}/models`, { query: { pageSize: 200 } });
        const model = cheapest(models);
        if (!model) throw new Error('This key has no access to a model for text');
        await lab.post(`${HOST}/${model}:generateContent`, {
          contents: [{ role: 'user', parts: [{ text: 'Reply with ok' }] }],
          generationConfig: { maxOutputTokens: 16 },
        });
        return { name: 'Gemini' };
      } catch (error) {
        throw clear(error);
      }
    },
  },
  settings: {
    limit: number({
      optional: true,
      label: 'Monthly limit',
      unit: 'USD',
      min: 0,
      what: 'No more questions this month after this amount',
    }),
  },
  assistant: { api: 'google', models: 'list', paid: true },
});
