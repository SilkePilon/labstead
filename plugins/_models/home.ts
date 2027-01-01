import { type AssistantApi, type AssistantModel, definePlugin, type Finds, HttpError, refusalOf } from '@labstead/sdk';
import { type Any, many } from '../_media/api.ts';
import type { limit } from './define.ts';
import { billionsOf } from './offer.ts';

export const LEAST_CONTEXT = 12_000;
const GOOD_CONTEXT = '16,000';
const SMALL = 3_000_000_000;
const FEW_BILLIONS = 5;

export interface HomeModel {
  id: string;
  name?: string;
  size?: number;
  context?: number;
  price?: AssistantModel['price'];
}
export interface HomeService {
  id: string;
  name: string;
  what: string;
  about?: string;
  logo: string;
  popular: number;
  finds?: Finds;
  example: string;
  key?: { what: string; label?: string; optional?: boolean };
  guide: {
    get: string;
    steps: string[];
    commands?: { label: string; text: string; what?: string }[];
    docs: string;
    why?: string;
    access?: string;
  };
  api?: Partial<AssistantApi>;
  settings?: { limit: typeof limit };
  models: (lab: Any) => Promise<HomeModel[]>;
  version?: (lab: Any) => Promise<string | undefined>;
  none: string;
  proof?: (lab: Any, model: HomeModel) => Promise<void>;
}

export const nameOf = (id: string) => id.slice(id.lastIndexOf('/') + 1).replace(/\.gguf$/i, '');
const isSmall = ({ id, size }: HomeModel) =>
  size === undefined ? (billionsOf(id) ?? FEW_BILLIONS) < FEW_BILLIONS : size < SMALL;
export const offered = (models: HomeModel[]): AssistantModel[] =>
  models.map((model) => ({
    id: model.id,
    name: model.name ?? nameOf(model.id),
    for: isSmall(model) ? 'fast' : 'chat',
    ...(model.price ? { price: model.price } : {}),
  }));
export const toolQuestion = (model: string) => ({
  model,
  max_tokens: 1,
  messages: [{ role: 'user', content: 'Reply with ok' }],
  tools: [
    { type: 'function', function: { name: 'none', description: 'Does nothing', parameters: { type: 'object' } } },
  ],
});

const told = (error: unknown, needsKey: boolean) => {
  if (!(error instanceof HttpError) || refusalOf(error.status, error.text) !== 'key') return error;
  return new HttpError(
    401,
    needsKey ? 'The API key is not valid' : 'The server asks for an API key, or this one is wrong',
  );
};

export const defineHome = (service: HomeService) => {
  const { id, name, what, logo, popular, finds, guide, key, api } = service;
  const keyless = key?.optional !== false;
  return definePlugin({
    id,
    name,
    what,
    about: service.about ?? 'Answers questions with a model on own hardware. No data leaves the network.',
    group: 'Assistant',
    logo,
    popular,
    ...(finds ? { finds } : {}),
    connect: {
      fields: {
        address: { type: 'address', label: 'Address', example: service.example },
        key: {
          type: 'secret',
          label: key?.label ?? 'API key',
          what: key?.what ?? 'Only when the server asks for one',
          ...(keyless ? { optional: true } : {}),
        },
      },
      headers: { Authorization: 'Bearer {key}' },
      guide: { access: 'AI requests', why: 'No key needed, unless the server has one', ...guide },
      test: async (lab: Any) => {
        try {
          const models = await service.models(lab);
          const first = models[0];
          if (!first) throw new Error(service.none);
          await service.proof?.(lab, first);
          const version = await service.version?.(lab);
          const short = first.context !== undefined && first.context < LEAST_CONTEXT;
          return {
            name,
            ...(version ? { version } : {}),
            about: short
              ? `Set the context to ${GOOD_CONTEXT} or more, now it is ${first.context}`
              : many(models.length, 'model'),
          };
        } catch (error) {
          throw told(error, !keyless);
        }
      },
    },
    ...(service.settings ? { settings: service.settings } : {}),
    assistant: {
      api: 'openai-compatible',
      models: 'list',
      ...api,
      list: async (lab: Any) => offered(await service.models(lab)),
    },
  });
};
