import { defineModels } from '../_models/define.ts';
import known from '../_models/known/fireworks.ts';

interface Model {
  name: string;
  displayName?: string;
  createTime?: string;
  supportsTools?: boolean;
  deprecationDate?: { year: number; month: number; day: number } | null;
}
interface Page {
  models?: Model[];
  nextPageToken?: string;
}
const LIST = 'https://api.fireworks.ai/v1/accounts/fireworks/models';
const MOST_PAGES = 5;
const isGone = ({ deprecationDate: date }: Model) =>
  Boolean(date && Date.UTC(date.year, date.month - 1, date.day) < Date.now());

export default defineModels({
  id: 'fireworks',
  name: 'Fireworks AI',
  what: 'Many open AI models with one key',
  logo: 'fireworks',
  popular: 4,
  reach: ['api.fireworks.ai'],
  address: 'https://api.fireworks.ai/inference/v1',
  example: 'fw_…',
  guide: {
    steps: [
      'Open *API keys* in the settings of Fireworks AI',
      'Select *Create API key* and enter a name',
      'Copy the key. It is only shown once',
    ],
    url: 'https://app.fireworks.ai/settings/users/api-keys',
    docs: 'https://docs.fireworks.ai/getting-started/quickstart',
  },
  known,
  offers: async (lab) => {
    const models: Model[] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < MOST_PAGES; page++) {
      const answer: Page = await lab.get<Page>(LIST, {
        query: { filter: 'supports_serverless=true', pageSize: 200, pageToken },
      });
      models.push(...(answer.models ?? []));
      pageToken = answer.nextPageToken || undefined;
      if (!pageToken) break;
    }
    return models.map((model) => ({
      id: model.name,
      ...(model.displayName ? { name: model.displayName } : {}),
      since: known.models[model.name] ? undefined : Date.parse(model.createTime ?? '') || undefined,
      tools: Boolean(model.supportsTools),
      ...(isGone(model) ? { old: true } : {}),
    }));
  },
});
