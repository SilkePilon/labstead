import { checkService, rows } from '../../_models/test/service.ts';

const host = 'https://bedrock-mantle.eu-central-1.api.aws/v1';
checkService({
  id: 'bedrock',
  name: 'Bedrock',
  fields: { region: 'bedrock-mantle.eu-central-1.api.aws' },
  list: `${host}/models`,
  chat: `${host}/chat/completions`,
  models: rows(
    'openai.gpt-oss-120b',
    'openai.gpt-oss-20b',
    'minimax.minimax-m2.5',
    'anthropic.claude-opus-5-5',
    'openai.gpt-6-luna',
    'xai.grok-4.3',
    'google.gemma-4-31b',
    'someone.unknown-1',
  ),
  offered: ['minimax.minimax-m2.5', 'openai.gpt-oss-120b', 'openai.gpt-oss-20b'],
  asked: 'openai.gpt-oss-20b',
});
