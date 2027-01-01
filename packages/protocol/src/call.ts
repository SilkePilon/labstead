import type { Permission } from '@labstead/sdk';
import type { z } from 'zod';

export interface Call<Input = unknown, Output = unknown> {
  what: string;
  input: z.ZodType<Input>;
  permission: Permission | 'open' | 'anyone' | 'owner';
  reads: boolean;
  readonly _output?: Output;
}
const make =
  (reads: boolean) =>
  <Output = void>(permission: Call['permission'], what: string) =>
  <Input>(input: z.ZodType<Input>): Call<Input, Output> => ({ what, input, permission, reads });
export const call = make(false);
export const read = make(true);

export interface Trouble {
  code: string;
  message: string;
  fields?: Record<string, string>;
  retryAfter?: number;
}

export type InputOf<C> = C extends Call<infer Input, unknown> ? Input : never;
export type OutputOf<C> = C extends { readonly _output?: infer Output } ? Exclude<Output, undefined> : never;
