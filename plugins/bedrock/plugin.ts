import { defineModels, regionOf } from '../_models/define.ts';
import known from '../_models/known/bedrock.ts';

const regions = {
  'us-east-1': 'US East (N. Virginia)',
  'us-east-2': 'US East (Ohio)',
  'us-west-2': 'US West (Oregon)',
  'eu-central-1': 'Europe (Frankfurt)',
  'eu-west-1': 'Europe (Ireland)',
  'eu-west-2': 'Europe (London)',
  'eu-north-1': 'Europe (Stockholm)',
  'eu-south-1': 'Europe (Milan)',
  'ap-northeast-1': 'Asia Pacific (Tokyo)',
  'ap-northeast-2': 'Asia Pacific (Seoul)',
  'ap-south-1': 'Asia Pacific (Mumbai)',
  'ap-southeast-1': 'Asia Pacific (Singapore)',
  'ap-southeast-2': 'Asia Pacific (Sydney)',
  'ap-southeast-3': 'Asia Pacific (Jakarta)',
  'ap-southeast-4': 'Asia Pacific (Melbourne)',
  'sa-east-1': 'South America (São Paulo)',
};
const hostOf = (region: string) => `bedrock-mantle.${region}.api.aws`;

export default defineModels({
  id: 'bedrock',
  name: 'Bedrock',
  what: 'Open AI models on AWS',
  logo: 'bedrock',
  popular: 8,
  reach: ['{region}'],
  address: 'https://{region}/v1',
  after: {
    region: regionOf(
      Object.fromEntries(Object.entries(regions).map(([region, name]) => [hostOf(region), name])),
      'The region in which the key was created',
    ),
  },
  guide: {
    steps: [
      'Open *API keys* in the menu of the Bedrock console and check the region',
      'Open *Long-term API keys*, then *Generate long-term API keys*',
      'Choose an expiration time and select *Generate*',
      'Copy the key',
    ],
    url: 'https://console.aws.amazon.com/bedrock',
    docs: 'https://docs.aws.amazon.com/bedrock/latest/userguide/api-keys.html',
    why: 'Billed by AWS. The key can only use Bedrock',
  },
  known,
  strict: true,
  never: /^(anthropic\.|openai\.gpt-\d|xai\.|google\.gemma-4)/,
  thinking: 'none',
});
