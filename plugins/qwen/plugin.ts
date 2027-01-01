import { defineModels, regionOf } from '../_models/define.ts';
import known from '../_models/known/qwen.ts';

export default defineModels({
  id: 'qwen',
  name: 'Qwen',
  what: 'AI models on Alibaba Cloud Model Studio',
  logo: 'qwen',
  popular: 7,
  reach: [
    'dashscope-intl.aliyuncs.com',
    'dashscope.aliyuncs.com',
    'cn-hongkong.dashscope.aliyuncs.com',
    '*.maas.aliyuncs.com',
  ],
  address: 'https://{region}/compatible-mode/v1',
  after: {
    region: regionOf(
      {
        'dashscope-intl.aliyuncs.com': 'Singapore',
        '{workspace}.eu-central-1.maas.aliyuncs.com': 'Germany (Frankfurt)',
        '{workspace}.us-east-1.maas.aliyuncs.com': 'US (Virginia)',
        '{workspace}.ap-northeast-1.maas.aliyuncs.com': 'Japan (Tokyo)',
        'cn-hongkong.dashscope.aliyuncs.com': 'Hong Kong (China)',
        'dashscope.aliyuncs.com': 'China (Beijing)',
      },
      'The region in which the key was created',
    ),
    workspace: {
      type: 'text',
      label: 'Workspace ID',
      optional: true,
      what: 'Only for Frankfurt, Virginia and Tokyo. The first part of the API Host',
    },
  },
  example: 'sk-…',
  guide: {
    steps: [
      'Open *API Key* in Model Studio and choose a region in the upper-right corner',
      'Select *Create API Key*, then *OK*',
      'Copy the key. It is only shown once',
      'Frankfurt, Virginia and Tokyo: copy the first part of the *API Host* too',
    ],
    url: 'https://modelstudio.console.alibabacloud.com/ap-southeast-1/settings/api-key',
    docs: 'https://www.alibabacloud.com/help/en/model-studio/get-api-key',
    why: 'Billed by Alibaba Cloud. A key of a Coding Plan or Token Plan does not work here',
  },
  known,
  own: /^(qwen|qwq)/,
  proof: async (lab) => {
    if (String(lab.config.region ?? '').includes('{workspace}') && !lab.config.workspace)
      throw new Error('This region needs the workspace ID, the first part of the API Host');
  },
});
