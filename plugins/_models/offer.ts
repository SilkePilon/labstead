import type { AssistantModel } from '@labstead/sdk';

export interface KnownModel {
  name: string;
  since: string;
  price?: number[];
  old?: boolean;
  early?: boolean;
}
export interface Known {
  at: string;
  models: Record<string, KnownModel>;
  without: string[];
}
export interface Offer {
  id: string;
  name?: string;
  since?: number;
  tools?: boolean;
  old?: boolean;
  early?: boolean;
  price?: AssistantModel['price'];
}
export interface Taste {
  known?: Known;
  own?: RegExp;
  never?: RegExp;
  strict?: boolean;
}

const DAY = 86_400_000;
const RECENT = 120 * DAY;
const DEAR = 12;
const SMALL = 40;
const light = /(^|[-_.:/\s])(mini|nano|lite|flash|flashx|haiku|luna|small|tiny|micro|instant|edge)([-_.:/\s\d]|$)/i;
const special =
  /(^|[-_.:/\s])(high-?speed|ultra-?fast|fast|turbo|spot|flex|prime|priority|us|eu|code|coder|codex|vision|vl|legal|exp|preview)([-_.:/\s\d]|$)/i;
const unfit = /guard|translat|moderation/i;
const mute =
  /embed|rerank|whisper|tts|audio|voxtral|speech|image|imagine|video|realtime|live|transcri|safety|ocr|prompt-|parse|detector|reward|starcoder|diffusion|orpheus|omni/i;

export const billionsOf = (id: string) => {
  const sizes = [...id.matchAll(/(?:^|[-_/:])e?(\d+(?:\.\d+)?)b(?=$|[-_:.])/gi)].map(([, size]) => Number(size));
  return sizes.length ? Math.max(...sizes) : undefined;
};
export const isLight = (id: string) => light.test(id) || (billionsOf(id) ?? SMALL) < SMALL;
const lastOf = (id: string) => id.slice(id.lastIndexOf('/') + 1);

const merged = (offer: Offer, known?: Known): Offer => {
  const fact = known?.models[offer.id];
  if (!fact) return known?.without.includes(offer.id) ? { ...offer, tools: false } : offer;
  const [input, output, cached] = fact.price ?? [];
  return {
    tools: true,
    name: fact.name,
    since: Date.parse(fact.since) || undefined,
    ...(fact.old ? { old: true } : {}),
    ...(fact.early ? { early: true } : {}),
    ...(input !== undefined && output !== undefined
      ? { price: { input, output, ...(cached === undefined ? {} : { cached }), estimate: true } }
      : {}),
    ...Object.fromEntries(Object.entries(offer).filter(([, value]) => value !== undefined)),
  } as Offer;
};

const rankOf = (offer: Offer, newest: number, own?: RegExp) => {
  const { id, since = 0, price, early } = offer;
  if (isLight(id)) return 0;
  if (own && !own.test(id)) return 1;
  if (special.test(lastOf(id)) || early) return 2;
  if (!price || price.output > DEAR || newest - since > RECENT) return 3;
  return 4;
};

export function modelsOf(offers: Offer[], { known, own, never, strict }: Taste = {}): AssistantModel[] {
  const sure = strict ? offers.filter(({ id }) => known?.models[id]) : [];
  const usable = (sure.length ? sure : offers)
    .map((offer) => merged(offer, known))
    .filter(({ id, tools, old }) => id && !old && (tools ?? !mute.test(id)) && !unfit.test(id) && !never?.test(id));
  const large = usable.filter(({ id }) => !isLight(id) && (!own || own.test(id)));
  const newest = Math.max(0, ...large.map(({ since = 0 }) => since));
  const rank = (offer: Offer) => rankOf(offer, newest, own);
  const dear = (offer: Offer) => (rank(offer) === 4 ? (offer.price?.output ?? 0) : 0);
  return usable
    .sort(
      (a, b) => rank(b) - rank(a) || dear(b) - dear(a) || (b.since ?? 0) - (a.since ?? 0) || a.id.length - b.id.length,
    )
    .map(({ id, name, price }) => ({
      id,
      name: name ?? lastOf(id),
      for: isLight(id) ? 'fast' : 'chat',
      ...(price ? { price } : {}),
    }));
}

export const cheapestOf = (models: AssistantModel[]): AssistantModel | undefined => {
  const cost = ({ price }: AssistantModel) => (price ? price.output : Number.POSITIVE_INFINITY);
  return [...models].sort((a, b) => cost(a) - cost(b) || Number(b.for === 'fast') - Number(a.for === 'fast'))[0];
};
