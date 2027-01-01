import type { Model } from '@labstead/protocol';
import type { AssistantApi, AssistantModel } from '@labstead/sdk';
import { z } from 'zod';
import type { Core } from '../core.ts';
import { messageOf, Problem } from '../problem.ts';

export interface Price {
  input: number;
  output: number;
  cached?: number;
  estimate?: boolean;
}
export interface Brain extends Model {
  api: AssistantApi['api'];
  model: string;
  price: Price | null;
  paid: boolean;
  effort?: AssistantApi['effort'];
}
export interface Door {
  api: AssistantApi['api'];
  address?: string;
  key?: string;
  thinking?: AssistantApi['thinking'];
  body?: AssistantApi['body'];
}

const claude: (AssistantModel & { price: Price })[] = [
  { id: 'claude-opus-5-6', name: 'Claude Opus 5.6', for: 'chat', price: { input: 4, output: 20, cached: 0.2 } },
  { id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6', for: 'chat', price: { input: 2, output: 10, cached: 0.1 } },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', for: 'fast', price: { input: 0.1, output: 0.5 } },
];
const homes: Partial<Record<AssistantApi['api'], string>> = {
  anthropic: 'https://api.anthropic.com/v1',
  openai: 'https://api.openai.com/v1',
  google: 'https://generativelanguage.googleapis.com/v1beta',
};
const modelsSchema = z
  .array(
    z.object({
      id: z.string().min(1).max(200),
      name: z.string().min(1).max(200),
      for: z.enum(['chat', 'fast']),
      price: z
        .object({
          input: z.number().min(0),
          output: z.number().min(0),
          cached: z.number().min(0).optional(),
          estimate: z.boolean().optional(),
        })
        .optional(),
    }),
  )
  .max(1000);
const KEPT = 30 * 60_000;
const FAILED = 30_000;
const light = /(^|[-_.:/])(mini|nano|lite|flash|haiku|small|tiny|fast|instant)([-_.:/]|$)/i;
const mute =
  /embed|rerank|moderation|whisper|tts|audio|speech|image|imagen|dall-?e|veo|video|realtime|live|transcri|translate|instruct|guard|robotics|computer-use|aqa|ocr/i;

export const baseOf = (address: string) => {
  const url = new URL(/^https?:\/\//i.test(address) ? address : `http://${address}`);
  const path = url.pathname.replace(/\/+$/, '');
  return `${url.origin}${path || '/v1'}`;
};

const filled = (template: string, ofField: (field: string) => string | undefined) =>
  template.replace(/\{(\w+)\}/g, (_all, field: string) => (ofField(field) ?? '').replace(/\/+$/, ''));

interface Listed {
  id?: string;
  name?: string;
  display_name?: string;
  displayName?: string;
  created?: number;
  supportedGenerationMethods?: string[];
  supported_parameters?: string[];
  pricing?: { prompt?: string; completion?: string; input_cache_read?: string };
}
const perMillion = (text: string | undefined) => {
  const value = Number(text);
  return text !== undefined && Number.isFinite(value) && value >= 0 ? value * 1e6 : undefined;
};
const priceOf = ({ pricing }: Listed): Price | undefined => {
  const input = perMillion(pricing?.prompt);
  const output = perMillion(pricing?.completion);
  const cached = perMillion(pricing?.input_cache_read);
  return input === undefined || output === undefined
    ? undefined
    : { input, output, ...(cached === undefined ? {} : { cached }) };
};
const readList = (api: AssistantApi['api'], list: Listed[]): AssistantModel[] =>
  list
    .filter((one) => {
      const id = one.id ?? one.name ?? '';
      if (!id || mute.test(id)) return false;
      if (api === 'openai') return /^(gpt|chatgpt|o\d)/.test(id) && !/search|\d{4}-\d\d-\d\d$/.test(id);
      if (api === 'google') return one.supportedGenerationMethods?.includes('generateContent') ?? false;
      return !one.supported_parameters || one.supported_parameters.includes('tools');
    })
    .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
    .map((one) => {
      const id = (one.id ?? one.name ?? '').replace(/^models\//, '');
      const price = priceOf(one);
      return {
        id,
        name: one.display_name ?? one.displayName ?? (one.id ? (one.name ?? id) : id),
        for: light.test(id) ? 'fast' : 'chat',
        ...(price ? { price } : {}),
      };
    });

async function fetchList({ api, address, key }: Door): Promise<AssistantModel[]> {
  const base = address ? baseOf(address) : homes[api];
  if (!base) throw new Problem(422, 'address', 'The address of this service is missing');
  const headers: Record<string, string> =
    api === 'anthropic'
      ? { 'x-api-key': key ?? '', 'anthropic-version': '2023-06-01' }
      : api === 'google'
        ? { 'x-goog-api-key': key ?? '' }
        : key
          ? { authorization: `Bearer ${key}` }
          : {};
  const query = api === 'anthropic' ? '?limit=100' : api === 'google' ? '?pageSize=200' : '';
  const answer = await fetch(`${base}/models${query}`, { headers, signal: AbortSignal.timeout(10_000) });
  if (!answer.ok) throw new Error(`The list of models answered with status ${answer.status}`);
  const body = (await answer.json()) as { data?: Listed[]; models?: Listed[] };
  return readList(api, body.data ?? body.models ?? []);
}

const withClaude = (list: AssistantModel[]): AssistantModel[] => {
  const first = claude.filter((one) => list.some((other) => other.id === one.id));
  return [...first, ...list.filter((one) => !first.some((other) => other.id === one.id))];
};

export const createModels = (core: Core) => {
  const log = core.log('assistant');
  const kept = new Map<string, { until: number; list: Promise<AssistantModel[]> }>();

  const door = (connection: string): Door | null => {
    const own = core.plugins.connection(connection);
    const entry = own && core.plugins.loaded(own.plugin)?.entry;
    if (!own || !entry?.assistant) return null;
    const fields = Object.entries(entry.connect?.fields ?? {});
    const secret = fields.find(([, field]) => field.type === 'secret')?.[0];
    const place = fields.find(([, field]) => field.type === 'address')?.[0];
    const key = secret && core.plugins.secret(connection, secret);
    const { api, address: fixed, thinking, body } = entry.assistant;
    const ofField = (name: string) =>
      own.fields[name] || (fields.find(([field]) => field === name)?.[1] as { default?: string } | undefined)?.default;
    const address = fixed?.includes('{')
      ? filled(filled(fixed, ofField), ofField)
      : (place && own.fields[place]) || fixed;
    return {
      api,
      ...(key ? { key } : {}),
      ...(address ? { address } : {}),
      ...(thinking ? { thinking } : {}),
      ...(body ? { body } : {}),
    };
  };
  const ownList = async (plugin: string, connection: string) => {
    if (!core.plugins.loaded(plugin)?.plugin.assistant?.list) return undefined;
    const answer = await core.plugins.call(connection, ['assistant', 'list'], [], { me: core.access.system('site') });
    return modelsSchema.nullish().parse(answer) as AssistantModel[] | null | undefined;
  };
  const listOf = (plugin: string, connection: string, api: AssistantApi): Promise<AssistantModel[]> => {
    const { models } = api;
    if (models !== 'list') return Promise.resolve(models.length || api.api !== 'anthropic' ? models : claude);
    const known = kept.get(connection);
    if (known && known.until > Date.now()) return known.list;
    const open = door(connection);
    const entry = {
      until: Date.now() + KEPT,
      list: open
        ? ownList(plugin, connection)
            .then((list) => list ?? fetchList(open))
            .then((list) => (api.api === 'anthropic' ? withClaude(list) : list))
            .catch((error) => {
              entry.until = Date.now() + FAILED;
              log.warn('The list of models could not be read', { connection, error: messageOf(error) });
              return api.api === 'anthropic' ? claude : [];
            })
        : Promise.resolve([]),
    };
    kept.set(connection, entry);
    return entry.list;
  };
  const all = async (): Promise<Brain[]> => {
    const lists = await Promise.all(
      core.plugins.providers('assistant').map(async ({ plugin, connection }) => {
        const entry = core.plugins.loaded(plugin)?.entry;
        const own = core.plugins.connection(connection);
        if (!entry?.assistant || !own || own.state === 'off') return [];
        const { api, effort } = entry.assistant;
        const chosen = core.plugins.state(plugin)?.settings.paid;
        const paid = typeof chosen === 'boolean' ? chosen : (entry.assistant.paid ?? false);
        return (await listOf(plugin, connection, entry.assistant)).map(
          (model): Brain => ({
            id: `${connection}/${model.id}`,
            model: model.id,
            name: model.name,
            provider: entry.name,
            ...(entry.logo ? { logo: entry.logo } : {}),
            connection,
            for: model.for,
            local: !paid,
            api,
            paid,
            ...(effort ? { effort } : {}),
            price: model.price ?? claude.find((one) => model.id.startsWith(one.id))?.price ?? null,
          }),
        );
      }),
    );
    return lists.flat();
  };
  const pick = async (wanted?: string | null, role: Model['for'] = 'chat'): Promise<Brain> => {
    const list = await all();
    const { assistant } = core.settings.get();
    const main = list.find((one) => one.id === assistant.model) ?? list.find((one) => one.for === 'chat') ?? list[0];
    const chosen = wanted ? list.find((one) => one.id === wanted) : undefined;
    if (wanted && !chosen && wanted !== assistant.model)
      throw new Problem(422, 'model', 'This model is not available anymore');
    const found = chosen ?? (role === 'fast' ? (list.find((one) => one.id === assistant.fast) ?? main) : main);
    if (!found) throw new Problem(409, 'model', 'No AI service is connected. Connect one under Plugins');
    return found;
  };
  return { all, pick, door, forget: () => kept.clear() };
};
export type Models = ReturnType<typeof createModels>;
