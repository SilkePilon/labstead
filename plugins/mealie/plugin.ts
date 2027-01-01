import { type Draft, definePlugin, stat, todo } from '@labstead/sdk';
import { dateAhead, dueOnDay } from '../_daily/due.ts';
import { type Any, cap, pageAt, type Row } from '../_media/api.ts';

const HOME = '/api/households';
const MOST_MEALS = 50;
const MOST_ITEMS = 500;
const MOST_LISTS = 50;

interface Page {
  total: number;
  items: Row[];
}

async function collectRecipes(lab: Any): Promise<Draft<typeof stat>[]> {
  const { totalRecipes } = await lab.get<Row>(`${HOME}/statistics`);
  return [{ id: 'recipes', name: 'Recipes', value: totalRecipes, unit: 'recipes', order: 1, link: pageAt(lab, '/') }];
}

async function collectMeals(lab: Any): Promise<Draft<typeof todo>[]> {
  const today = dateAhead(0);
  const { items } = await lab.get<Page>(`${HOME}/mealplans`, {
    query: {
      start_date: today,
      end_date: dateAhead(Number(lab.settings.days) - 1),
      perPage: MOST_MEALS,
      orderBy: 'date',
      orderDirection: 'asc',
    },
  });
  return items.map(({ id, date, entryType, title, recipe }) => ({
    id: `meal-${id}`,
    name: recipe?.name || title || cap(entryType),
    type: 'meal',
    place: cap(entryType),
    ...dueOnDay(date > today ? date : today),
    link: pageAt(lab, '/household/mealplan/planner/view'),
    cannot: ['complete'],
  }));
}

async function collectLists(lab: Any): Promise<Draft<typeof todo>[]> {
  const [lists, open] = await Promise.all([
    lab.get<Page>(`${HOME}/shopping/lists`, { query: { perPage: MOST_LISTS } }),
    lab.get<Page>(`${HOME}/shopping/items`, { query: { perPage: MOST_ITEMS, queryFilter: 'checked = false' } }),
  ]);
  const counts = Map.groupBy(open.items, ({ shoppingListId }) => shoppingListId);
  return lists.items.flatMap(({ id, name }) => {
    const count = counts.get(id)?.length ?? 0;
    if (!count) return [];
    return {
      id: `list-${id}`,
      name: name || 'Shopping list',
      type: 'shopping',
      state: 'open',
      count,
      link: pageAt(lab, `/shopping-lists/${id}`),
      cannot: ['complete'],
    };
  });
}

export default definePlugin({
  id: 'mealie',
  name: 'Mealie',
  what: 'Planned meals, shopping lists and recipes',
  about: 'Shows what is planned to eat, how many items are open on the shopping lists and the number of recipes.',
  group: 'Home',
  popular: 59,
  logo: 'mealie',
  provides: { stat, todo },
  finds: {
    images: ['ghcr.io/mealie-recipes/mealie', 'hkotel/mealie'],
    charts: ['mealie'],
    port: 9000,
    probe: { path: '/api/app/about', contains: '"enableOidc"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:9925' },
      token: { type: 'secret', label: 'API token' },
    },
    headers: { Authorization: 'Bearer {token}' },
    guide: {
      get: 'Create API token',
      steps: [
        'Open the profile with the name at the top left, then *API Tokens*',
        'Enter a name under *Token Name* and select *Generate*',
        'Copy the token. Mealie shows it once',
      ],
      access: 'Everything of this account',
      wide: true,
      why: 'Mealie has no tokens that only read. An account without extra rights is enough',
      open: { label: 'Open API tokens', path: '/user/profile/api-tokens' },
      docs: 'https://docs.mealie.io/documentation/getting-started/api-usage/',
    },
    test: async (lab) => {
      const [{ version }] = await Promise.all([lab.get<Row>('/api/app/about'), lab.get<Row>(`${HOME}/statistics`)]);
      if (!version) throw new Error('There is no Mealie at this address');
      return { version: String(version).replace(/^v/, '') };
    },
  },
  settings: {
    days: { type: 'count', label: 'Days of the meal plan', default: 7, min: 1, max: 31 },
  },
  collect: {
    meals: { every: '10m', gives: ['todo'], run: async (lab) => ({ todo: await collectMeals(lab) }) },
    lists: { every: '2m', gives: ['todo'], run: async (lab) => ({ todo: await collectLists(lab) }) },
    recipes: { every: '1h', gives: ['stat'], run: async (lab) => ({ stat: await collectRecipes(lab) }) },
  },
});
