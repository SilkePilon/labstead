import type { TalkPart, WidgetOffer } from '@labstead/protocol';
import type { z } from 'zod';
import type { Core, Who } from '../../core.ts';
import type { Sight } from './sight.ts';

export type Shown = Extract<TalkPart, { type: 'widget' | 'approval' | 'blocked' | 'diff' }>;
export interface Hand {
  core: Core;
  who: Who;
  acts: Who;
  sight: Sight;
  signal: AbortSignal;
  from: 'chat' | 'report' | 'agent';
  asked: string;
  widgets: WidgetOffer[];
  foreign: boolean;
  show(part: Shown): void;
}
export interface Told {
  text: string;
  done?: string;
  foreign?: boolean;
}
export class Refusal extends Error {}

export interface Step {
  icon: string;
  busy: string;
  done: string;
}
export interface Skill<Input = never> {
  name: string;
  title: string;
  what: string | ((hand: Hand) => string);
  input: z.ZodType<Input>;
  writes?: boolean;
  offered?(hand: Hand): boolean;
  step(input: Input, hand: Hand): Step;
  run(input: Input, hand: Hand): Promise<Told> | Told;
}
export const skill = <Input>(one: Skill<Input>): Skill<never> => one as unknown as Skill<never>;
