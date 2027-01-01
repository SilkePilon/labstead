import { type Draft, definePlugin, flag, HttpError, stat, todo } from '@labstead/sdk';
import { dueAtTime, startOfToday } from '../_daily/due.ts';
import { type Any, DAY, pageAt, type Row } from '../_media/api.ts';

const API = '/api/v1';
const PER_PAGE = 50;
const MOST_PAGES = 4;
const NOON = DAY / 2;

const endOf = (days: number) => new Date(startOfToday() + (days + 1) * DAY + DAY / 24).setHours(0, 0, 0, 0);

let path = `${API}/tasks`;
async function askTasks(lab: Any, query: Row) {
  const answer = await lab.fetch(path, { query });
  if (answer.status === 404 && !path.endsWith('/all')) {
    path = `${API}/tasks/all`;
    return lab.fetch(path, { query });
  }
  return answer;
}

async function readTasks(lab: Any, before: number, most = MOST_PAGES) {
  const tasks: Row[] = [];
  let pages = 1;
  for (let page = 1; page <= Math.min(pages, most); page++) {
    const answer = await askTasks(lab, {
      filter: `done = false && due_date < "${new Date(before).toISOString()}"`,
      sort_by: 'due_date',
      order_by: 'asc',
      per_page: PER_PAGE,
      page,
    });
    if (!answer.ok) throw new HttpError(answer.status, undefined, await answer.text());
    tasks.push(...(((await answer.json()) as Row[] | null) ?? []));
    pages = Number(answer.headers['x-pagination-total-pages'] ?? 1);
  }
  return tasks;
}

async function readProjects(lab: Any): Promise<Map<number, string>> {
  const projects = await lab.get<Row[] | null>(`${API}/projects`, { query: { per_page: PER_PAGE } });
  return new Map((projects ?? []).map(({ id, title }) => [id, title]));
}

async function collectTasks(lab: Any) {
  const days = Number(lab.settings.days);
  const tasks = (await readTasks(lab, endOf(days))).map((task) => ({
    task,
    due: dueAtTime(task.due_date),
  }));
  const late = tasks.filter(({ due }) => due.state === 'overdue').length;
  const coming = tasks.length - late;
  const link = pageAt(lab, '/tasks/by/upcoming');
  const counts: Draft<typeof stat>[] = [
    { id: 'due', name: 'Due', value: tasks.length, unit: 'tasks', order: 1, link },
    { id: 'overdue', name: 'Overdue', value: late, unit: 'tasks', order: 2, link },
  ];
  if (!lab.settings.titles) {
    const base = { type: 'task' as const, link, cannot: ['complete'] };
    const today = days ? { name: 'Tasks' } : { name: 'Tasks today', dueAt: startOfToday() + NOON, wholeDay: true };
    const groups: Draft<typeof todo>[] = [
      { ...base, id: 'overdue', name: 'Overdue tasks', state: 'overdue', count: late },
      { ...base, ...today, id: 'open', state: 'open', count: coming },
    ];
    return { stat: counts, todo: groups.filter(({ count }) => count) };
  }
  const projects = await readProjects(lab);
  return {
    stat: counts,
    todo: tasks.map(
      ({ task, due }): Draft<typeof todo> => ({
        id: String(task.id),
        name: task.title,
        type: 'task',
        place: projects.get(task.project_id),
        ...due,
        link: pageAt(lab, `/tasks/${task.id}`),
      }),
    ),
  };
}

export default definePlugin({
  id: 'vikunja',
  name: 'Vikunja',
  what: 'Tasks that are due and overdue',
  about: 'Shows how many tasks are due today and overdue. With titles on, it shows each one and completes it.',
  group: 'Home',
  popular: 54,
  logo: 'vikunja',
  provides: { stat, todo },
  finds: {
    images: ['vikunja/vikunja', 'ghcr.io/go-vikunja/vikunja'],
    charts: ['vikunja'],
    port: 3456,
    probe: { path: '/api/v1/info', contains: '"link_sharing_enabled"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:3456' },
      token: { type: 'secret', label: 'API token' },
    },
    headers: { Authorization: 'Bearer {token}' },
    guide: {
      get: 'Create API token',
      steps: [
        'Open *Settings*, then *API Tokens*, and select *Create a token*',
        'Choose *Read All* for *Tasks* and for *Projects*',
        'To complete tasks from here, also choose *Read One* and *Update* for *Tasks*',
        'Choose a date far away, select *Create token* and copy it',
      ],
      access: 'Reads tasks, and completes them if chosen',
      open: { label: 'Open API tokens', path: '/user/settings/api-tokens' },
      docs: 'https://vikunja.io/docs/api-tokens/',
    },
    test: async (lab) => {
      const { version } = await lab.get<Row>(`${API}/info`);
      if (!version) throw new Error('There is no Vikunja at this address');
      await readTasks(lab, 0, 1);
      return { version: String(version).replace(/^v/, '') };
    },
  },
  settings: {
    days: {
      type: 'count',
      label: 'Days ahead',
      what: 'How early a task is shown. 0 is only today',
      unit: 'days',
      default: 0,
      min: 0,
      max: 30,
    },
    titles: flag({
      label: 'Titles of tasks',
      what: 'Shows every task with its title and project. When off, only numbers',
      default: false,
    }),
  },
  collect: {
    tasks: { every: '2m', gives: ['stat', 'todo'], run: collectTasks },
  },
  actions: {
    complete: {
      on: 'todo',
      run: async (lab, { item }) => {
        const place = `${API}/tasks/${encodeURIComponent(item.id)}`;
        const task = await lab.get<Row>(place);
        await lab.post(place, { ...task, done: true });
        lab.refresh('tasks');
      },
    },
  },
});
