import type { Item, Kind } from '@labstead/sdk';
import { measure, parseFilter, say, sourceOf } from '@labstead/sdk/recipe';
import { z } from 'zod';
import { unitsOf } from './clock.ts';
import { type Column, columnOf } from './past.ts';
import { inputsOf, isLong, issueLine, kindLine, plainFields, signature, title, write } from './show.ts';
import { appOf, type Sight } from './sight.ts';
import { fit, many, oneLine } from './text.ts';
import { type Hand, Refusal, skill } from './types.ts';

export const needKind = (sight: Sight, id: string): Kind => {
  const kind = sight.kindOf(id) ?? sight.kinds().find((one) => one.plural.toLowerCase() === id.toLowerCase());
  if (kind) return kind;
  const known = sight.kinds().map((one) => one.id);
  throw new Refusal(`There is no kind "${oneLine(id, 40)}" here. Kinds: ${known.join(', ') || 'none'}`);
};
export const needItem = (sight: Sight, kind: string, id: string): Item => {
  const real = needKind(sight, kind);
  const item = sight.pick(real.id, id);
  if (item) return item;
  const near = sight.search(id, 5).items.slice(0, 5);
  throw new Refusal(
    `There is no ${real.id} "${oneLine(id, 60)}".${near.length ? ` Close matches: ${near.map((one) => `${one.kind} ${title(one)}`).join(', ')}` : ''}`,
  );
};

export const find = skill({
  name: 'find',
  title: 'Find things and abilities',
  what: 'Searches by words in everything that is known here: items (apps, machines, disks and so on) by name, kinds of data with their fields, actions and questions. Use it when the id of an item or the right kind, action or question is not clear yet.',
  input: z.object({
    text: z.string().min(1).max(200).describe('Words to look for, such as "jellyfin" or "certificate"'),
  }),
  step: () => ({ icon: 'search', busy: 'Searching…', done: 'Searched' }),
  run({ text }, { sight }) {
    const hits = sight.search(text);
    const lines = [
      ...hits.items.map((item) => `- item ${item.kind} ${title(item)}${stateOf(sight, item)}`),
      ...hits.kinds.slice(0, 4).map((kind) => kindLine(kind).replace('- ', '- kind ')),
      ...hits.actions
        .slice(0, 6)
        .map((action) => `- action ${action.on ? `on ${action.on}: ` : ''}${signature(action, sight.ruleFor(action))}`),
      ...hits.questions.slice(0, 6).map((question) => {
        const input = inputsOf(question.input);
        return `- question ${question.call}${input ? `(${input})` : ''}${question.on ? ` on ${question.on}` : ''}: ${question.what}`;
      }),
    ];
    const { text: shown, cut } = fit(lines);
    if (!shown)
      return { text: 'Nothing matches these words. Try another word, or list_items of a kind.', done: 'Nothing found' };
    return {
      text: shown + (cut ? `\n${many(cut, 'more match', 'more matches')} not shown` : ''),
      done: `Found ${many(lines.length, 'match', 'matches')}`,
    };
  },
});
const stateOf = (sight: Sight, item: Item) => {
  const kind = sight.kindOf(item.kind);
  const value = kind?.state && (item as unknown as Record<string, unknown>)[kind.state];
  return value ? `, ${value}` : '';
};

const filledIn = (item: Item, key: string) => {
  const value = (item as unknown as Record<string, unknown>)[key];
  return value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && !value.length);
};
const MOST_ROWS = 50;
const cell = (text: string | undefined) => (text ?? '').replaceAll('|', '/');
export const listItems = skill({
  name: 'list_items',
  title: 'List items',
  what: [
    'Lists items of one kind as a table, with the total number. Use filter, sort and fields to get exactly what is needed.',
    'filter: conditions joined with "and", such as: state is down | memory > 2 GiB | memoryUsed > 80% | machine is mini | expiresAt within 14d | since older than 30d | problem is not empty. Words without an operator search in names.',
    'A field can get a suffix: .share (percent of its size), .left (free), .full (time until full), .growth (per day), .mean .high .low (over period), .cost (per month, for power). Counters such as restarts show the increase in the period.',
  ].join('\n'),
  input: z.object({
    kind: z.string().max(80),
    filter: z.string().max(300).optional(),
    sort: z.string().max(80).optional().describe('Field to sort by, with optional suffix'),
    order: z.enum(['highest', 'lowest']).optional().describe('Default highest'),
    fields: z.array(z.string().max(80)).max(10).optional().describe('Default: state and the main facts'),
    period: z.string().max(10).optional().describe('For counters and averages: 24h (default), 7d, 30d'),
    limit: z.number().int().min(1).max(MOST_ROWS).optional().describe('Default 20'),
  }),
  step: ({ kind }, { sight }) => {
    const plural = (sight.kindOf(kind)?.plural ?? kind).toLowerCase();
    return { icon: sight.kindOf(kind)?.icon ?? 'search', busy: `Reading ${plural}…`, done: `Read ${plural}` };
  },
  async run({ kind: id, filter, sort, order = 'highest', fields, period, limit = 20 }, { core, sight }) {
    const now = Date.now();
    const kind = needKind(sight, id);
    const all = sight.items(kind.id);
    const parsed = parseFilter(filter, kind);
    if (!parsed.ok) throw new Refusal(`The filter does not work: ${parsed.fault}`);
    let rows = all.filter((item) => parsed.test(item, { now, nameOf: sight.nameOf }));
    const total = rows.length;
    const column = async (name: string, items: Item[]): Promise<Column> => {
      const made = await columnOf(core, sight, kind, name.replace(`${kind.id}.`, ''), items, period, now);
      if (typeof made === 'string') throw new Refusal(made);
      return made;
    };
    if (sort && !/^(name|id)$/.test(sort)) {
      const by = await column(sort, rows);
      const way = order === 'lowest' ? 1 : -1;
      const value = new Map(rows.map((item) => [item.id, by.value(item)]));
      const word = (item: Item) => String((item as unknown as Record<string, unknown>)[by.source.field] ?? '');
      const numbers = [...value.values()].some((one) => one !== null);
      rows = rows
        .filter((item) => !numbers || value.get(item.id) !== null)
        .sort((a, b) =>
          numbers
            ? (value.get(a.id)! - value.get(b.id)!) * way || a.name.localeCompare(b.name)
            : word(a).localeCompare(word(b)) * -way,
        );
    } else
      rows.sort(
        (a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }) * (order === 'lowest' || !sort ? 1 : -1),
      );
    const sorted = rows.length;
    rows = rows.slice(0, limit);
    const wanted = new Set(
      fields?.length ? fields : [kind.state, ...(kind.facts ?? [])].filter((one) => one !== undefined),
    );
    if (sort && !/^(name|id)$/.test(sort)) wanted.add(sort);
    const units = unitsOf(core.settings.get());
    const columns = await Promise.all(
      [...wanted]
        .filter((name) => !/^(name|id)$/.test(name))
        .map(async (name) => {
          const bare = name.replace(`${kind.id}.`, '');
          const field = kind.fields[bare];
          if (bare === 'app' || bare === 'machine') {
            return {
              head: bare,
              read: (item: Item) => (item[bare] && !sight.hides(bare, item[bare]) ? item[bare] : ''),
            };
          }
          if (field && !field.counter) {
            const fault = sourceOf(`${kind.id}.${bare}`, sight.kindOf);
            if (typeof fault === 'string') throw new Refusal(fault);
            return { head: bare, read: (item: Item) => write(item, bare, field, core, sight, { text: 100 }) };
          }
          const made = await column(bare, rows);
          const over = made.source.past === null ? '' : ` in ${period ?? '24h'}`;
          const head = made.source.way === 'full' || made.source.way === 'growth' ? bare : `${bare}${over}`;
          return {
            head,
            read: (item: Item) => {
              const value = made.value(item);
              return value === null ? 'unknown' : say(measure(value, made.source.value, made.source.field, units));
            },
          };
        }),
    );
    const head = ['id', 'name', ...columns.map((one) => one.head)].join(' | ');
    const { text, cut } = fit(
      rows.map((item) =>
        [item.id, oneLine(item.name, 60), ...columns.map((one) => one.read(item))].map(cell).join(' | '),
      ),
    );
    const plural = (total === 1 ? kind.name : kind.plural).toLowerCase();
    const shown = rows.length - cut;
    const others = plainFields(kind)
      .map(([key]) => key)
      .filter((key) => !wanted.has(key) && rows.some((item) => filledIn(item, key)));
    const old = rows.filter((item) => item.lost !== undefined).map(({ id }) => id);
    const notes = [
      `${total} ${plural}${filter ? ` match, of ${all.length}` : ''}`,
      sorted < total && `${total - sorted} without a value for ${sort} are left out`,
      shown < sorted && `only ${shown} shown. Use filter, sort or limit to see others`,
      old.length > 0 && `not seen now, so these values are old: ${old.slice(0, 20).join(', ')}`,
    ].filter(Boolean);
    return {
      text: `${notes.join('. ')}.${shown ? `\n${head}\n${text}` : ''}${others.length && !fields?.length ? `\nMore fields with values: ${others.slice(0, 24).join(', ')}` : ''}`,
      done: `Read ${total} ${plural}`,
      foreign: rows.some((item) => isLong(item, kind)),
    };
  },
});

const minutesSince = (time: number) => Math.max(1, Math.round((Date.now() - time) / 60_000));
const beside = (sight: Sight, item: Item) => {
  const lines: string[] = [];
  const app = item.kind === 'app' ? item.id : undefined;
  const machine = item.kind === 'machine' ? item.id : undefined;
  if (!app && !machine) return lines;
  for (const kind of sight.kinds()) {
    if (kind.id === item.kind) continue;
    const list = sight.items(kind.id).filter((one) => (app ? one.app === app : one.machine === machine));
    if (!list.length) continue;
    const names = list.slice(0, 6).map((one) => `${one.id}${stateOf(sight, one)}`);
    lines.push(`- ${kind.id}: ${names.join('; ')}${list.length > 6 ? ` and ${list.length - 6} more` : ''}`);
  }
  return lines;
};
const abilityNames = ['logs', 'setup', 'history'] as const;
export const readItem = skill({
  name: 'read_item',
  title: 'Read one item',
  what: 'Reads everything about one item: all fields, open issues, related items and the actions that are possible now.',
  input: z.object({ kind: z.string().max(80), id: z.string().max(300).describe('Id or exact name') }),
  step: ({ id, kind }, { sight }) => {
    const name = oneLine(sight.pick(kind, id)?.name ?? id, 40);
    return { icon: sight.kindOf(kind)?.icon ?? 'eye', busy: `Reading ${name}…`, done: `Read ${name}` };
  },
  run({ kind: kindId, id }, { core, sight }) {
    const item = needItem(sight, kindId, id);
    const kind = sight.kindOf(item.kind)!;
    const facts = plainFields(kind).flatMap(([key, field]) => {
      const value = write(item, key, field, core, sight, { long: true, text: field.type === 'text' ? 900 : 200 });
      return value === undefined ? [] : [`${key}: ${value}`];
    });
    for (const key of ['app', 'machine'] as const) {
      const value = item[key];
      if (value && item.kind !== key && !sight.hides(key, value)) facts.push(`${key}: ${value}`);
    }
    const app = appOf(item);
    const issues = sight
      .issues()
      .filter((issue) => issue.on === item.id || (item.kind === 'app' && issue.app === item.id));
    const can = abilityNames.filter((ability) => core.plugins.able(item.kind, item.id, ability));
    const actions = sight.abilitiesOf(item);
    const near = beside(sight, item);
    const sections = [
      `${item.kind} ${title(item)}`,
      item.lost !== undefined && `not seen for ${minutesSince(item.lost)} minutes, so these values are old`,
      ...facts,
      item.link && /^https?:/.test(item.link) && `link: ${oneLine(item.link)}`,
      issues.length > 0 &&
        `\nOpen issues:\n${issues
          .slice(0, 8)
          .map((issue) => issueLine(issue, sight))
          .join('\n')}`,
      near.length > 0 && `\nRelated:\n${near.join('\n')}`,
      can.includes('logs') && sight.may('logs', app) === 'allow' && '\nLogs can be read.',
      actions.length > 0 &&
        `\nActions:\n${actions.map((action) => `- ${signature(action, sight.ruleFor(action, app))}`).join('\n')}`,
    ].filter((line): line is string => Boolean(line));
    const { text, cut } = fit(sections.flatMap((one) => one.split('\n')));
    return {
      text: text + (cut ? `\n${many(cut, 'line')} cut off` : ''),
      done: `Read ${oneLine(item.name, 40)}`,
      foreign: isLong(item, kind),
    };
  },
});

export const listIssues = skill({
  name: 'list_issues',
  title: 'List issues',
  what: 'Lists everything that is wrong or needs attention now, worst first. The best start for "is everything ok?".',
  input: z.object({}),
  step: () => ({ icon: 'alert', busy: 'Checking issues…', done: 'Checked issues' }),
  run(_, { sight }: Hand) {
    const open = sight
      .issues()
      .filter((issue) => !issue.ended)
      .sort((a, b) => Number(b.tone === 'bad') - Number(a.tone === 'bad') || b.since - a.since);
    const counts = sight
      .kinds()
      .filter((kind) => ['app', 'machine', 'site'].includes(kind.id))
      .map((kind) => {
        const items = sight.items(kind.id);
        const states = Map.groupBy(items, (item) =>
          item.lost === undefined
            ? String((item as unknown as Record<string, unknown>)[kind.state ?? 'state'])
            : 'not seen now',
        );
        return `${many(items.length, kind.name.toLowerCase(), kind.plural.toLowerCase())}: ${[...states].map(([state, list]) => `${list.length} ${state}`).join(', ')}`;
      });
    const loud = open.filter((issue) => !issue.muted).length;
    const { text, cut } = fit(open.map((issue) => issueLine(issue, sight)));
    return {
      text: [
        open.length ? `${many(open.length, 'open issue')}, ${open.length - loud} muted` : 'No open issues.',
        text,
        cut && `${many(cut, 'issue')} not shown`,
        ...counts,
      ]
        .filter(Boolean)
        .join('\n'),
      done: open.length ? `Found ${many(open.length, 'issue')}` : 'Found no issues',
    };
  },
});
