import { type Draft, definePlugin, stat, todo } from '@labstead/sdk';
import { dateAhead, dueAtTime, dueOnDay } from '../_daily/due.ts';
import { type Any, pageAt, type Row } from '../_media/api.ts';

const OPEN = { 'query[]': 'done=0' };
type Todo = Draft<typeof todo>;

const dayOf = (text: unknown) => String(text ?? '').slice(0, 10);
const isNear = (text: unknown, last: string) => Boolean(text) && dayOf(text) <= last;
const cannot = ['complete'];

async function collectFood(lab: Any) {
  const [volatile, locations] = await Promise.all([
    lab.get<Record<string, Row[]>>('/api/stock/volatile', { query: { due_soon_days: Number(lab.settings.food) } }),
    lab.get<Row[]>('/api/objects/locations'),
  ]);
  const places = new Map(locations.map(({ id, name }) => [id, name]));
  const { due_products: due = [], overdue_products: late = [], expired_products: expired = [] } = volatile;
  const missing = volatile.missing_products ?? [];
  const link = pageAt(lab, '/stockoverview');
  const food = [...new Map([...due, ...late, ...expired].map((one) => [one.product_id, one])).values()];
  const todos: Todo[] = food.map(({ product_id: id, product, best_before_date: date }) => ({
    id: `food-${id}`,
    name: product?.name ?? 'Product',
    type: 'expiry',
    place: places.get(product?.location_id),
    ...dueOnDay(date),
    link,
    cannot,
  }));
  if (missing.length)
    todos.push({
      id: 'missing',
      name: 'Missing products',
      type: 'shopping',
      state: 'open',
      count: missing.length,
      link,
      cannot,
    });
  const counts: Draft<typeof stat>[] = [
    { id: 'expiring', name: 'Expiring', value: food.length, unit: 'products', order: 1, link },
    { id: 'missing', name: 'Missing', value: missing.length, unit: 'products', order: 2, link },
  ];
  return { todo: todos, stat: counts };
}

async function collectChores(lab: Any): Promise<Todo[]> {
  const last = dateAhead(Number(lab.settings.chores));
  const [chores, tasks] = await Promise.all([lab.get<Row[]>('/api/chores'), lab.get<Row[]>('/api/tasks')]);
  return [
    ...chores
      .filter(({ next_estimated_execution_time: next }) => isNear(next, last))
      .map(({ chore_id: id, chore_name: name, track_date_only: isDay, next_estimated_execution_time: next }) => ({
        id: `chore-${id}`,
        name,
        type: 'chore' as const,
        ...(isDay ? dueOnDay(next) : dueAtTime(String(next).replace(' ', 'T'))),
        link: pageAt(lab, '/choresoverview'),
      })),
    ...tasks
      .filter(({ due_date: due }) => isNear(due, last))
      .map(({ id, name, due_date: due, category }) => ({
        id: `task-${id}`,
        name,
        type: 'task' as const,
        place: category?.name ?? undefined,
        ...dueOnDay(due),
        link: pageAt(lab, '/tasks'),
      })),
  ];
}

async function collectLists(lab: Any): Promise<Todo[]> {
  const [lists, entries] = await Promise.all([
    lab.get<Row[]>('/api/objects/shopping_lists'),
    lab.get<Row[]>('/api/objects/shopping_list', { query: OPEN }),
  ]);
  return lists.flatMap(({ id, name }) => {
    const count = entries.filter((entry) => entry.shopping_list_id === id).length;
    if (!count) return [];
    const link = pageAt(lab, `/shoppinglist?list=${id}`);
    return { id: `list-${id}`, name, type: 'shopping' as const, state: 'open' as const, count, link, cannot };
  });
}

export default definePlugin({
  id: 'grocy',
  name: 'Grocy',
  what: 'Food that expires, chores and shopping lists',
  about: 'Shows food that expires soon, missing products, chores and tasks that are due, and open shopping lists.',
  group: 'Home',
  popular: 49,
  logo: 'grocy',
  provides: { todo, stat },
  finds: {
    images: ['linuxserver/grocy', 'grocy/frontend', 'grocy/grocy'],
    charts: ['grocy'],
    port: 80,
    probe: { path: '/login', contains: '<title>Login | Grocy' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:9283' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { 'GROCY-API-KEY': '{key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Select the wrench at the top right, then *Manage API keys*',
        'Select *Add* and enter a description',
        'Copy the key',
      ],
      access: 'Everything of this account',
      wide: true,
      why: 'Grocy has no keys that only read. An account with few permissions limits it',
      open: { label: 'Open API keys', path: '/manageapikeys' },
      docs: 'https://github.com/grocy/grocy#rest-api',
    },
    test: async (lab) => {
      const { grocy_version: version } = await lab.get<Row>('/api/system/info');
      if (!version) throw new Error('There is no Grocy at this address');
      return { version: version.Version };
    },
  },
  settings: {
    food: {
      type: 'count',
      label: 'Food ahead',
      what: 'How early food that expires is shown',
      unit: 'days',
      default: 5,
      min: 0,
      max: 60,
    },
    chores: {
      type: 'count',
      label: 'Chores and tasks ahead',
      what: 'How early they are shown. 0 is only today',
      unit: 'days',
      default: 1,
      min: 0,
      max: 60,
    },
  },
  collect: {
    chores: { every: '2m', gives: ['todo'], run: async (lab) => ({ todo: await collectChores(lab) }) },
    lists: { every: '5m', gives: ['todo'], run: async (lab) => ({ todo: await collectLists(lab) }) },
    food: { every: '15m', gives: ['todo', 'stat'], run: collectFood },
  },
  actions: {
    complete: {
      on: 'todo',
      run: async (lab, { item }) => {
        const [, kind, id] = /^(chore|task)-(.+)$/.exec(item.id) ?? [];
        if (!kind || !id) throw new Error('Grocy cannot complete this');
        await lab.post(`/api/${kind}s/${encodeURIComponent(id)}/${kind === 'chore' ? 'execute' : 'complete'}`, {});
        lab.refresh('chores');
      },
    },
  },
});
