import { type Draft, definePlugin, HostError, stat, todo } from '@labstead/sdk';
import { dateAhead, dueOnDay } from '../_daily/due.ts';
import { type Any, pageAt, type Row, timeOf } from '../_media/api.ts';

const MOST_MEALS = 100;
const ITEMS_PER_PAGE = 200;
const MOST_PAGES = 5;

interface Page {
  count: number;
  next: string | null;
  results: Row[];
}

const countRecipes = (lab: Any) =>
  lab.get<Page>('/api/recipe/', { query: { page_size: 1 } }).catch((error: unknown) => {
    if (error instanceof HostError && error.code === 'denied')
      throw new HostError('login', 'The token is wrong, has expired or has no scope "read"');
    throw error;
  });

async function collectRecipes(lab: Any): Promise<Draft<typeof stat>[]> {
  const { count } = await countRecipes(lab);
  return [{ id: 'recipes', name: 'Recipes', value: count, unit: 'recipes', order: 1, link: pageAt(lab, '/') }];
}

async function collectMeals(lab: Any): Promise<Draft<typeof todo>[]> {
  const today = dateAhead(0);
  const { results } = await lab.get<Page>('/api/meal-plan/', {
    query: { from_date: today, to_date: dateAhead(Number(lab.settings.days) - 1), page_size: MOST_MEALS },
  });
  return results.map(({ id, title, recipe_name: recipe, meal_type_name: meal, from_date: from }) => ({
    id: `meal-${id}`,
    name: title || recipe || meal || 'Meal',
    type: 'meal',
    place: meal || undefined,
    ...dueOnDay(from > today ? from : today),
    link: pageAt(lab, '/mealplan'),
    cannot: ['complete'],
  }));
}

async function readEntries(lab: Any) {
  const entries: Row[] = [];
  for (let page = 1; page <= MOST_PAGES; page++) {
    const { results, next } = await lab.get<Page>('/api/shopping-list-entry/', {
      query: { page_size: ITEMS_PER_PAGE, page },
    });
    entries.push(...results);
    if (!next) break;
  }
  return entries;
}

async function collectShopping(lab: Any): Promise<Draft<typeof todo>[]> {
  const count = (await readEntries(lab)).filter(
    ({ checked, delay_until: later }) => !checked && !((timeOf(later) ?? 0) > Date.now()),
  ).length;
  if (!count) return [];
  return [
    {
      id: 'shopping',
      name: 'Shopping list',
      type: 'shopping',
      state: 'open',
      count,
      link: pageAt(lab, '/shopping'),
      cannot: ['complete'],
    },
  ];
}

export default definePlugin({
  id: 'tandoor',
  name: 'Tandoor Recipes',
  what: 'Planned meals, shopping list and recipes',
  about: 'Shows what is planned to eat, how many items are open on the shopping list and the number of recipes.',
  group: 'Home',
  popular: 51,
  logo: 'tandoor-recipes',
  provides: { stat, todo },
  finds: {
    images: ['ghcr.io/tandoorrecipes/recipes', 'vabene1111/recipes'],
    charts: ['tandoor', 'tandoor-recipes'],
    port: 80,
    probe: { path: '/manifest.json', contains: 'Tandoor Recipes' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8080' },
      token: { type: 'secret', label: 'Access token' },
    },
    headers: { Authorization: 'Bearer {token}' },
    guide: {
      get: 'Create access token',
      steps: [
        'Open *Settings*, then *API*, and add an *Access Token*',
        'Enter *read* under *Scope* and a date under *Valid Until*',
        'Save it and copy the *Token*',
      ],
      access: 'Read only',
      open: { label: 'Open settings', path: '/settings/api' },
      docs: 'https://docs.tandoor.dev/features/authentication/',
    },
    test: async (lab) => {
      await countRecipes(lab);
      const { version } = await lab.get<Row>('/api/server-settings/current/');
      return { version };
    },
  },
  settings: {
    days: { type: 'count', label: 'Days of the meal plan', default: 7, min: 1, max: 31 },
  },
  collect: {
    meals: { every: '10m', gives: ['todo'], run: async (lab) => ({ todo: await collectMeals(lab) }) },
    shopping: { every: '2m', gives: ['todo'], run: async (lab) => ({ todo: await collectShopping(lab) }) },
    recipes: { every: '1h', gives: ['stat'], run: async (lab) => ({ stat: await collectRecipes(lab) }) },
  },
});
