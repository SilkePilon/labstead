import { checkService } from '../../_models/test/service.ts';

checkService({
  id: 'groq',
  name: 'Groq',
  list: 'https://api.groq.com/openai/v1/models',
  chat: 'https://api.groq.com/openai/v1/chat/completions',
  models: {
    object: 'list',
    data: [
      { id: 'openai/gpt-oss-20b', created: 1754407957, active: true },
      { id: 'openai/gpt-oss-120b', created: 1754408224, active: true },
      { id: 'whisper-large-v3', created: 1693721698, active: true },
      { id: 'meta-llama/llama-prompt-guard-2-22m', created: 1748632101, active: true },
      { id: 'groq/compound', created: 1756949530, active: true },
      { id: 'openai/gpt-oss-safeguard-20b', created: 1761708789, active: true },
      { id: 'gone/model-70b', created: 1761708789, active: false },
    ],
  },
  offered: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'],
  asked: 'openai/gpt-oss-20b',
});
