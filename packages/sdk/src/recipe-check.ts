import { isMeasured } from './fields.ts';
import { parseFilter } from './filter.ts';
import type { Kind } from './kind.ts';
import { spanOf } from './measure.ts';
import { type Recipe, type Show, shows, sizes } from './recipe.ts';
import { type RecipeSource, sourceOf } from './recipe-read.ts';

export const LONG_TITLE = 24;
export const SHORT_TITLE = 13;

export interface RuleCheck {
  id: 'one' | 'kit' | 'chart' | 'size' | 'title' | 'color' | 'reads' | 'acts';
  name: string;
  why: string;
  ok: boolean;
  faults: string[];
}
export interface CheckTools {
  kindOf: (id: string) => Kind | undefined;
  actionOf?: (kind: string, action: string) => boolean;
}

const keys = new Set(['title', 'reads', 'shows', 'filter', 'sort', 'total', 'size', 'action', 'period']);
const looks = /^(colou?rs?|tone|accent|font|css|style|class|html|script|image|picture|icon|logo|background)$/i;
const charts: readonly Show[] = ['bars', 'graph', 'meter'];
const ofString = (value: unknown) => (typeof value === 'string' ? value : undefined);

export function checkRecipe(input: unknown, { kindOf, actionOf }: CheckTools): { recipe: Recipe; checks: RuleCheck[] } {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const list = (Array.isArray(raw.shows) ? raw.shows : []).map(String);
  const recipe = {
    title: ofString(raw.title)?.trim() ?? '',
    reads: ofString(raw.reads)?.trim() ?? '',
    shows: list as Show[],
    ...(ofString(raw.filter)?.trim() ? { filter: ofString(raw.filter)!.trim() } : {}),
    ...(raw.sort === undefined || raw.sort === null ? {} : { sort: raw.sort as Recipe['sort'] }),
    ...(raw.total === undefined || raw.total === null ? {} : { total: raw.total as Recipe['total'] }),
    size: raw.size as Recipe['size'],
    ...(ofString(raw.action)?.trim() ? { action: ofString(raw.action)!.trim() } : {}),
    ...(ofString(raw.period)?.trim() ? { period: ofString(raw.period)!.trim() } : {}),
  } satisfies Recipe;

  const source = sourceOf(recipe.reads, kindOf, recipe.period);
  const found: RecipeSource | undefined = typeof source === 'string' ? undefined : source;
  const kind = found && kindOf(found.kind);
  const has = (show: Show) => recipe.shows.includes(show);
  const checks: RuleCheck[] = [];
  const rule = (id: RuleCheck['id'], name: string, why: string, faults: (string | false | undefined)[]) => {
    const real = faults.filter((fault): fault is string => Boolean(fault));
    checks.push({ id, name, why, ok: !real.length, faults: real });
  };

  rule('one', 'Single purpose', 'One number or one list', [
    has('number') && has('list') && 'Show a number or a list, not both',
    !has('number') && !has('list') && 'Start with a number or a list',
    has('number') &&
      found &&
      !found.way &&
      !isMeasured(found.from) &&
      `${found.reads} is not a number. Use ${found.kind}.count with a filter, or show a list`,
    has('list') && recipe.total && 'A list has no total. Leave total out',
  ]);
  const unknown = recipe.shows.find((show) => !shows.includes(show));
  const strange = Object.keys(raw).filter((key) => !keys.has(key));
  rule('kit', 'Standard components', 'Up to three standard components', [
    unknown && `"${unknown}" is not a component. Use: ${shows.join(', ')}`,
    !recipe.shows.length && 'Choose at least one component',
    recipe.shows.length > 3 && 'Use three components at most',
    new Set(recipe.shows).size < recipe.shows.length && 'Use every component once',
    ...strange.filter((key) => !looks.test(key)).map((key) => `"${key}" is not a part of a recipe`),
    recipe.sort && !['highest', 'lowest', 'newest'].includes(recipe.sort) && 'sort is highest, lowest or newest',
    recipe.total && !['sum', 'mean'].includes(recipe.total) && 'total is sum or mean',
  ]);
  rule('chart', 'Single chart', 'One chart per widget', [
    recipe.shows.filter((show) => charts.includes(show)).length > 1 && 'Use one of bars, graph and meter',
    has('list') && charts.some(has) && 'A list already has its own meters. Leave bars, graph and meter out',
    has('graph') &&
      found &&
      !(found.from.history && (!found.way || ['rise', 'mean', 'high', 'low'].includes(found.way))) &&
      `${found.reads} has no history for a graph. Use bars`,
  ]);
  rule('size', 'Standard size', 'Lists need medium or large, numbers never need large', [
    !sizes.includes(recipe.size) && 'size is small, medium or large',
    has('list') && recipe.size === 'small' && 'A list needs medium or large',
    has('number') && recipe.size === 'large' && 'A number needs small or medium',
  ]);
  const longest = recipe.size === 'small' ? SHORT_TITLE : LONG_TITLE;
  rule('title', 'Title length', `Up to ${longest} characters at this size`, [
    !recipe.title && 'Give it a title',
    recipe.title.length > longest &&
      `The title has ${recipe.title.length} characters, ${longest} is the most at size ${recipe.size}`,
    /\b(my|your|you|me)\b/i.test(recipe.title) && 'Write the title as a noun, without my or your',
    /[\p{Extended_Pictographic}<>{}]/u.test(recipe.title) && 'Use only words in the title',
  ]);
  rule('color', 'Color use', 'Accent color only. Amber and red are reserved for warnings and failures', [
    ...strange
      .filter((key) => looks.test(key))
      .map((key) => `"${key}" can not be set. Every widget uses the same look`),
  ]);
  const filter = kind ? parseFilter(recipe.filter, kind, found.value) : undefined;
  const span = recipe.period === undefined ? undefined : spanOf(recipe.period);
  rule('reads', 'Data access', 'Limited to the permissions of its plugin', [
    typeof source === 'string' && source,
    filter && !filter.ok && filter.fault,
    recipe.period !== undefined && span === undefined && 'Write the period as 24h, 7d or 30d',
    span !== undefined && span > 730 * 86_400_000 && 'The longest period is 2 years',
  ]);
  rule('acts', 'Action approval', 'Buttons follow the permission mode', [
    has('button') && !recipe.action && 'A button needs an action',
    recipe.action && !has('button') && 'An action needs the button component',
    recipe.action &&
      found &&
      actionOf &&
      !actionOf(found.kind, recipe.action) &&
      `"${recipe.action}" is not an action of ${found.kind}`,
    has('button') &&
      found &&
      (found.way === 'count' || recipe.total) &&
      !recipe.filter &&
      'A button for several items needs a filter',
  ]);
  return { recipe, checks };
}
export const faultsOf = (checks: readonly RuleCheck[]) => checks.flatMap((check) => check.faults);
