import { openPlugin } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { checkService, rows } from '../../_models/test/service.ts';

const common = {
  id: 'qwen',
  name: 'Qwen',
  models: rows('qwen4-max', 'qwen3.8-flash', 'glm-5.4', 'qwen3-embedding', 'qwen-image-3', 'qwen3.8-max'),
  offered: ['qwen3.8-max', 'qwen4-max', 'glm-5.4', 'qwen3.8-flash'],
  asked: 'qwen3.8-flash',
};
checkService({
  ...common,
  list: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models',
  chat: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions',
});
checkService({
  ...common,
  fields: { region: '{workspace}.eu-central-1.maas.aliyuncs.com', workspace: 'ws-1' },
  list: 'https://ws-1.eu-central-1.maas.aliyuncs.com/compatible-mode/v1/models',
  chat: 'https://ws-1.eu-central-1.maas.aliyuncs.com/compatible-mode/v1/chat/completions',
});
it('asks for the workspace when the region needs it', async () => {
  await using plugin = await openPlugin(new URL('..', import.meta.url), {
    fields: { key: 'x', region: '{workspace}.eu-central-1.maas.aliyuncs.com' },
  });
  await expect(plugin.test()).rejects.toThrow('workspace ID');
});
