import { type Item, isMeasured, type Kind, type Recipe } from '@labstead/sdk';
import {
  answerItems,
  checkRecipe,
  questionKind,
  questionOf,
  type Reading,
  type RecipeSource,
  readRecipe,
  say,
  sourceOf,
  waysOf,
} from '@labstead/sdk/recipe';
import type { Core, Who } from '../core.ts';
import { pastOf, readTools } from './tools/past.ts';
import { plainFields } from './tools/show.ts';
import type { Sight } from './tools/sight.ts';
import { oneLine } from './tools/text.ts';

export const recipeKinds = (sight: Sight) => {
  const asked = sight
    .queries()
    .filter(
      (one) =>
        one.list &&
        !one.on &&
        !Object.values(one.input ?? {}).some((field) => !field.optional && field.default === undefined),
    )
    .map((one) => questionKind(one));
  const all = new Map<string, Kind>(
    [...sight.kinds(), ...(sight.me.apps === null ? asked : [])].map((kind) => [kind.id, kind]),
  );
  return { all: [...all.values()], kindOf: (id: string) => all.get(id) };
};

const isEmpty = (value: unknown) => value === undefined || value === null || (Array.isArray(value) && !value.length);
const itemsIn = (sight: Sight, kind: string) => (questionOf(`${kind}.count`) ? undefined : sight.items(kind));
const isSilent = (items: readonly Item[] | undefined, field: string) =>
  items !== undefined && items.every((item) => isEmpty((item as unknown as Record<string, unknown>)[field]));

const sourceWords = (kind: Kind, items: readonly Item[] | undefined) =>
  plainFields(kind)
    .filter(([, field]) => field.type !== 'rows')
    .map(([key, field]) => {
      const name = items?.length && isSilent(items, key) ? `${key}!` : key;
      const marks = [
        field.states || field.choices ? Object.keys(field.states ?? field.choices ?? {}).join('|') : field.type,
        field.of && `of ${field.of}`,
        field.counter && 'increase in period',
        ...(isMeasured(field) ? waysOf(field).map((way) => `.${way}`) : []),
      ].filter(Boolean);
      return marks.length === 1 && marks[0] === 'text' ? name : `${name} (${marks.join(' ')})`;
    })
    .join(', ');
export const describeSources = (sight: Sight) =>
  recipeKinds(sight)
    .all.map((kind) => {
      const items = itemsIn(sight, kind.id);
      return `- ${kind.id}${items?.length === 0 ? '!' : ''}: ${oneLine(kind.what, 90)}. count, ${sourceWords(kind, items)}`;
    })
    .join('\n');

export const alike = (sight: Sight, source: RecipeSource, most = 6): string[] =>
  recipeKinds(sight)
    .all.flatMap((kind) => {
      const items = itemsIn(sight, kind.id);
      if (!items?.length) return [];
      return plainFields(kind).flatMap(([key, { type }]) =>
        type === source.from.type && !isSilent(items, key) ? [`${kind.id}.${key}`] : [],
      );
    })
    .filter((reads) => reads !== `${source.kind}.${source.field}`)
    .slice(0, most);

export const actionsFor = (sight: Sight) => (kind: string, action: string) =>
  sight.abilities().some((one) => one.on === kind && one.id === action);

export const checkFor = (sight: Sight, recipe: unknown) =>
  checkRecipe(recipe, { kindOf: recipeKinds(sight).kindOf, actionOf: actionsFor(sight) });

export async function readFor(
  core: Core,
  sight: Sight,
  recipe: Recipe,
  who: Who,
): Promise<Reading | { fault: string }> {
  const now = Date.now();
  const { kindOf } = recipeKinds(sight);
  const source = sourceOf(recipe.reads, kindOf, recipe.period);
  if (typeof source === 'string') return { fault: source };
  const question = questionOf(recipe.reads);
  const kind = kindOf(source.kind)!;
  const items: Item[] = question
    ? answerItems(kind, await core.tasks.ask({ question, input: {} }, who), now)
    : sight.items(source.kind);
  const past = await pastOf(
    core,
    source,
    items.map((item) => item.id),
    now,
  );
  return readRecipe(recipe, items, { ...readTools(core, sight, now, past), kindOf });
}
export const spoken = (reading: Reading, most = 6) => {
  const head = reading.headline ? say(reading.headline) : 'no data';
  const rows = reading.rows
    .slice(0, most)
    .map((row) => `${oneLine(row.name, 60)}${row.says.value ? ` ${say(row.says)}` : ''}`);
  return `Shows: ${head}${reading.line ? ` (${oneLine(reading.line, 100)})` : ''}. ${reading.rows.length} ${reading.rows.length === 1 ? 'row' : 'rows'}${rows.length ? `: ${rows.join(', ')}` : ''}${reading.rows.length > most ? ' and more' : ''}`;
};
