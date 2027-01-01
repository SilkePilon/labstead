import { defineHome } from '../_models/home.ts';

export default defineHome({
  id: 'jan',
  name: 'Jan',
  what: 'AI models on a PC',
  logo: 'jan',
  popular: 4,
  example: 'http://192.0.2.10:1337',
  key: { what: 'The one from the settings of the server', optional: false },
  guide: {
    get: 'Set up the server',
    steps: [
      'Open *Settings*, then *Local API Server*, and select *Configuration*',
      'Enter an *API Key* and set *Server Host* to `0.0.0.0`',
      'Leave *API Prefix* on `/v1` and select *Start Server*',
      'Use a model that can use tools, with a context of 16,000 tokens or more',
    ],
    docs: 'https://www.jan.ai/docs/desktop/api-server',
    why: 'Jan asks for a key as soon as other machines can reach it',
  },
  none: 'Jan has no model. Get one in Jan first',
  models: async (lab) => {
    const { data = [] } = await lab.get<{ data?: { id: string }[] }>('/v1/models');
    return data.map(({ id }) => ({ id }));
  },
});
