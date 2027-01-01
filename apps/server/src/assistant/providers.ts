import type { LanguageModel } from 'ai';
import { type Brain, baseOf, type Door } from './models.ts';
import { shaped } from './shape.ts';

type Options = Record<string, Record<string, string | boolean | number | { type: 'ephemeral' }>>;
export type Effort = 'low' | 'medium';
export interface Ready {
  model: LanguageModel;
  options: Options;
  reasoning: Effort | 'none' | 'provider-default';
}
export const cached: Options = { anthropic: { cacheControl: { type: 'ephemeral' } } };

export type OpenModel = typeof openModel;
export async function openModel(brain: Brain, door: Door, talk: string, effort: Effort): Promise<Ready> {
  const key = door.key ?? '';
  const baseURL = door.address ? baseOf(door.address) : undefined;
  const own = { apiKey: key, ...(baseURL ? { baseURL } : {}) };
  switch (brain.api) {
    case 'anthropic': {
      const { createAnthropic } = await import('@ai-sdk/anthropic');
      const fallback = !baseURL && /opus-5-[56]|sonnet-5-[56]|fable/.test(brain.model);
      return {
        model: createAnthropic(own)(brain.model),
        options: { anthropic: { ...cached.anthropic, ...(fallback ? { fallbacks: 'default' } : {}) } },
        reasoning: brain.effort ?? effort,
      };
    }
    case 'openai': {
      const { createOpenAI } = await import('@ai-sdk/openai');
      return {
        model: createOpenAI(own)(brain.model),
        options: { openai: { store: false, promptCacheKey: talk } },
        reasoning: brain.effort ?? effort,
      };
    }
    case 'google': {
      const { createGoogle } = await import('@ai-sdk/google');
      return { model: createGoogle(own)(brain.model), options: {}, reasoning: brain.effort ?? effort };
    }
    default: {
      const { createOpenAICompatible } = await import('@ai-sdk/openai-compatible');
      const provider = createOpenAICompatible({
        name: 'compatible',
        baseURL: baseURL ?? '',
        includeUsage: true,
        transformRequestBody: (body) => shaped(body, door),
        ...(key ? { apiKey: key } : {}),
      });
      return { model: provider(brain.model), options: {}, reasoning: brain.effort ?? 'provider-default' };
    }
  }
}
