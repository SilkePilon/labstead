import { HttpError } from '@labstead/sdk';
import { defineModels } from '../_models/define.ts';
import known from '../_models/known/azure-openai.ts';

const deploymentsOf = (text: unknown) =>
  String(text ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);

export default defineModels({
  id: 'azure-openai',
  name: 'Azure OpenAI',
  what: 'AI models in an own Azure resource',
  logo: 'azure',
  popular: 9,
  reach: [],
  api: 'openai',
  address: '{address}/openai/v1',
  before: {
    address: { type: 'address', label: 'Endpoint', example: 'https://my-resource.openai.azure.com' },
  },
  after: {
    model: {
      type: 'text',
      label: 'Deployment name',
      example: 'my-deployment',
      what: 'Several names with a comma between them',
    },
  },
  guide: {
    get: 'Get endpoint and key',
    steps: [
      'Open the resource in the Azure portal',
      'Copy the endpoint and one of the two keys',
      'Deploy a model that can use tools, when there is none',
      'Copy the name of the deployment. It can differ from the name of the model',
    ],
    url: 'https://portal.azure.com',
    open: 'Open Azure',
    docs: 'https://learn.microsoft.com/en-us/azure/foundry/openai/api-version-lifecycle',
    access: 'Everything in the resource',
    why: 'Azure has no smaller keys. Billed by Microsoft',
  },
  offers: async (lab) =>
    deploymentsOf(lab.config.model).map((id) => {
      const fact = known.models[id.toLowerCase()];
      const [input, output, cached] = fact?.price ?? [];
      return {
        id,
        name: fact?.name ?? id,
        tools: !known.without.includes(id.toLowerCase()),
        ...(input !== undefined && output !== undefined
          ? { price: { input, output, ...(cached === undefined ? {} : { cached }), estimate: true } }
          : {}),
      };
    }),
  proof: async (lab) => {
    const { pathname } = new URL(String(lab.config.address));
    if (pathname !== '/') throw new Error('Enter the endpoint without a path, such as https://name.openai.azure.com');
  },
  clear: (error) =>
    error instanceof HttpError && error.status === 404
      ? new Error('There is no deployment with this name. Copy the name from the list of deployments')
      : error,
});
