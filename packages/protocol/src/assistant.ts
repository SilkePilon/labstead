import type { Permission, Recipe } from '@labstead/sdk';
import { z } from 'zod';
import { sizeSchema } from './boards.ts';
import { call } from './call.ts';

export interface Model {
  id: string;
  name: string;
  provider: string;
  logo?: string;
  connection: string;
  for: 'chat' | 'fast';
  local: boolean;
}
export interface TalkHead {
  id: string;
  title: string;
  time: number;
  by: string;
  state: 'streaming' | 'approval' | 'done';
}
export interface Blocked {
  type: 'blocked';
  action: string;
  label: string;
  on?: { kind: string; id: string; name: string };
  input?: Record<string, unknown>;
  permission: Permission;
}
export type TalkPart =
  | { type: 'text'; text: string }
  | { type: 'step'; icon: string; text: string; state: 'busy' | 'done' | 'failed' }
  | { type: 'widget'; kind: string; source?: string; size: z.infer<typeof sizeSchema>; style?: string }
  | { type: 'approval'; task: string }
  | Blocked
  | { type: 'diff'; path: string; before: string; after: string };
export interface TalkTurn {
  id: string;
  from: 'user' | 'assistant';
  parts: TalkPart[];
  time: number;
  state: 'streaming' | 'approval' | 'done' | 'stopped' | 'failed';
  model?: { name: string; logo?: string };
  fault?: string;
}
export interface Talk extends TalkHead {
  turns: TalkTurn[];
}
export interface MadeWidget {
  id: string;
  recipe: Recipe;
  by: string;
  time: number;
  talk: { ask: string; steps: { icon: string; text: string }[]; text: string }[];
}
export interface Draft {
  recipe: Recipe | null;
  steps: { icon: string; text: string }[];
  text: string;
  ready?: { kind: string; name: string; source?: string };
  plugin?: { id: string; name: string };
  faults: string[];
}
export interface Usage {
  since: number;
  answers: number;
  input: number;
  cached: number;
  output: number;
  cost: number;
  exact: boolean;
  budget: number | null;
}
export interface Report {
  id: string;
  title: string;
  text: string;
  state: 'busy' | 'approval' | 'done' | 'failed';
  time: number;
  issue?: string;
  talk?: string;
  task?: string;
  parts?: TalkPart[];
}
const recipe = z.object({
  title: z.string().max(24),
  reads: z.string(),
  shows: z
    .array(z.enum(['number', 'line', 'bars', 'graph', 'meter', 'list', 'button']))
    .min(1)
    .max(3),
  filter: z.string().optional(),
  sort: z.enum(['highest', 'lowest', 'newest']).optional(),
  total: z.enum(['sum', 'mean']).optional(),
  size: z.enum(['small', 'medium', 'large']),
  action: z.string().optional(),
  period: z.string().optional(),
});
export const recipeSchema = recipe;

export const offerSchema = z.object({
  kind: z.string().max(80),
  name: z.string().max(60),
  what: z.string().max(200),
  sizes: z.array(sizeSchema).min(1).max(3),
  source: z.string().max(80).optional(),
});
export type WidgetOffer = z.infer<typeof offerSchema>;
const widgets = z.array(offerSchema).max(200).default([]);
export const chatSchema = z.object({
  talk: z.string().max(60).optional(),
  text: z.string().trim().min(1).max(8000),
  model: z.string().max(200).optional(),
  mode: z.enum(['read', 'ask', 'full']).optional(),
  widgets,
});
export type ChatInput = z.input<typeof chatSchema>;

export const assistant = {
  'assistant.models': call<Model[]>('status', 'Lists the AI models that can be used')(z.object({})),
  'assistant.talks': call<TalkHead[]>('status', 'Lists the own chats')(z.object({})),
  'assistant.talk': call<Talk>('status', 'Reads one of the own chats')(z.object({ id: z.string() })),
  'assistant.forget': call('status', 'Deletes one of the own chats')(z.object({ id: z.string() })),
  'assistant.stop': call('status', 'Stops an answer that is being written')(z.object({ id: z.string() })),
  'assistant.usage': call<Usage>('access', 'Shows what the assistant used and what it cost')(z.object({})),
  'assistant.draft': call<Draft>(
    'pages',
    'Makes a draft of a widget from a description',
  )(z.object({ id: z.string().optional(), ask: z.string().max(600), before: recipe.optional(), widgets })),
  'assistant.keep': call<MadeWidget>(
    'pages',
    'Saves a widget that the assistant made',
  )(
    z.object({
      id: z.string().optional(),
      recipe,
      talk: z
        .array(
          z.object({
            ask: z.string(),
            steps: z.array(z.object({ icon: z.string(), text: z.string() })),
            text: z.string(),
          }),
        )
        .default([]),
    }),
  ),
  'assistant.drop': call('pages', 'Deletes a widget that the assistant made')(z.object({ id: z.string() })),
  'assistant.look': call<Report>(
    'alerts',
    'Lets the assistant look for the cause of an alert',
  )(z.object({ issue: z.string() })),
};
