import { type AssistantApi, definePlugin, HttpError, number, refusalOf } from '@labstead/sdk';
import { type Any, many } from '../_media/api.ts';
import { cheapestOf, modelsOf, type Offer, type Taste } from './offer.ts';

type Field = Record<string, unknown> & { type: 'address' | 'choice' | 'text'; label: string; default?: string };
export const regionOf = (choices: Record<string, string>, what?: string): Field => ({
  type: 'choice',
  label: 'Region',
  choices,
  default: Object.keys(choices)[0]!,
  ...(what ? { what } : {}),
});
export interface Service extends Taste {
  id: string;
  name: string;
  what: string;
  about?: string;
  logo: string;
  popular: number;
  reach: string[];
  api?: AssistantApi['api'];
  address: string;
  before?: Record<string, Field>;
  after?: Record<string, Field>;
  example?: string;
  guide: { get?: string; steps: string[]; url: string; open?: string; docs: string; why?: string; access?: string };
  offers?: (lab: Any, address: string) => Promise<Offer[]>;
  proof?: (lab: Any) => Promise<void>;
  clear?: (error: unknown) => unknown;
  thinking?: AssistantApi['thinking'];
  body?: AssistantApi['body'];
}
interface Row {
  id: string;
  created?: number;
}

const filled = (text: string, { before, after }: Pick<Service, 'before' | 'after'>, lab: Any) =>
  text.replace(/\{(\w+)\}/g, (_all, name: string) =>
    String(lab.config[name] || ({ ...before, ...after }[name]?.default ?? '')).replace(/\/+$/, ''),
  );
export const addressOf = (service: Pick<Service, 'address' | 'before' | 'after'>, lab: Any) =>
  filled(filled(service.address, service, lab), service, lab);
export const secondsOf = (created: number | undefined) => (created && created > 1e9 ? created * 1000 : undefined);
export const listed = async (lab: Any, address: string): Promise<Offer[]> => {
  const { data = [] } = await lab.get<{ data?: Row[] }>(`${address}/models`);
  return data.map(({ id, created }) => ({ id, since: secondsOf(created) }));
};

export function told(error: unknown, name: string): unknown {
  if (!(error instanceof HttpError)) return error;
  switch (refusalOf(error.status, error.text)) {
    case 'key':
      return new HttpError(401, 'The API key is not valid');
    case 'credit':
      return new Error(`The credit at ${name} is used up. Add credit, then connect again`);
    case 'denied':
      return new Error(`${name} does not allow this key to ask a model. Check what the key may do`);
    case 'busy':
      return new Error(`${name} received too many questions. Try again in a minute`);
    case 'down':
      return new Error(`${name} has a problem right now. Try again later`);
    default:
      return error;
  }
}

const ask = (lab: Any, { api, address }: { api?: string; address: string }, model: string) =>
  api === 'openai'
    ? lab.post(`${address}/responses`, { model, input: 'Reply with ok', max_output_tokens: 16, store: false })
    : lab.post(`${address}/chat/completions`, {
        model,
        max_tokens: 16,
        messages: [{ role: 'user', content: 'Reply with ok' }],
      });

export const limit = number({
  optional: true,
  label: 'Monthly limit',
  unit: 'USD',
  min: 0,
  what: 'No more questions this month after this amount',
});

export const defineModels = (service: Service) => {
  const { id, name, what, logo, popular, reach, api, guide, thinking, body } = service;
  const { offers = listed } = service;
  const list = async (lab: Any) => modelsOf(await offers(lab, addressOf(service, lab)), service);
  return definePlugin({
    id,
    name,
    what,
    about: service.about ?? 'Answers questions, investigates outages and makes widgets within its permissions.',
    group: 'Assistant',
    logo,
    popular,
    reach,
    connect: {
      fields: {
        ...service.before,
        key: { type: 'secret', label: 'API key', ...(service.example ? { example: service.example } : {}) },
        ...service.after,
      },
      headers: { Authorization: 'Bearer {key}' },
      guide: {
        get: guide.get ?? 'Get API key',
        steps: guide.steps,
        access: guide.access ?? 'AI requests',
        why: guide.why ?? `Billed by ${name}`,
        open: { label: guide.open ?? 'Open API keys', url: guide.url },
        docs: guide.docs,
      },
      test: async (lab: Any) => {
        try {
          await service.proof?.(lab);
          const models = await list(lab);
          const model = cheapestOf(models);
          if (!model) throw new Error('This key has no access to a model that can use tools');
          await ask(lab, { api, address: addressOf(service, lab) }, model.id);
          return { name, about: many(models.length, 'model') };
        } catch (error) {
          throw told(service.clear?.(error) ?? error, name);
        }
      },
    },
    settings: { limit },
    assistant: {
      api: api ?? 'openai-compatible',
      address: service.address,
      models: 'list',
      paid: true,
      ...(thinking ? { thinking } : {}),
      ...(body ? { body } : {}),
      list,
    },
  });
};
