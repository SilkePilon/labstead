import { z } from 'zod';
import { call } from './call.ts';

export const sizeSchema = z.enum(['1x1', '2x1', '2x2']);
export type Size = z.infer<typeof sizeSchema>;
export const placedSchema = z.object({
  id: z.string().max(120),
  kind: z.string().max(80),
  size: sizeSchema,
  style: z.string().max(40).optional(),
  source: z.string().max(200).optional(),
  title: z.string().max(40).optional(),
  warn: z.number().optional(),
  options: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});
export type Placed = z.infer<typeof placedSchema>;
const wishes = z.object({ first: z.array(placedSchema), large: z.array(placedSchema), more: z.array(placedSchema) });
export const boardSchema = z.object({
  id: z.string().max(60),
  name: z.string().trim().min(1).max(40),
  icon: z.string().max(40).optional(),
  widgets: z.array(placedSchema).max(120),
  auto: z.boolean().optional(),
  wishes: wishes.optional(),
  order: z.number().int().min(0).optional(),
});
export type Board = z.infer<typeof boardSchema>;
export type Wishes = z.infer<typeof wishes>;

export const boards = {
  'boards.save': call<Board>('pages', 'Adds or changes a page')(boardSchema),
  'boards.order': call('pages', 'Changes the order of the pages')(z.object({ ids: z.array(z.string()) })),
  'boards.ready': call<Board[]>('pages', 'Lists pages that can be made from what is connected')(z.object({})),
  'boards.remove': call('pages', 'Removes a page')(z.object({ id: z.string() })),
};
