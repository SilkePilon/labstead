import { checkService, saved } from '../../_models/test/service.ts';

checkService({
  id: 'huggingface',
  name: 'Hugging Face',
  list: 'https://router.huggingface.co/v1/models',
  chat: 'https://router.huggingface.co/v1/chat/completions',
  models: saved(new URL('fixtures/models.json', import.meta.url)),
  offered: [
    'moonshotai/Kimi-K3.1-Pro',
    'openai/gpt-oss-120b',
    'Qwen/Qwen4-35B-A3B',
    'deepseek-ai/DeepSeek-V4.1-Flash',
    'zai-org/GLM-5.3-Flash',
    'openai/gpt-oss-20b',
  ],
  asked: 'Qwen/Qwen4-35B-A3B',
});
