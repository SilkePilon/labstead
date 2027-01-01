import { type CleanedWhere, createAdapterFactory } from 'better-auth/adapters';
import type { Cell, Db } from '../core.ts';

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;
const compare: Record<string, string> = { eq: '=', ne: '<>', lt: '<', lte: '<=', gt: '>', gte: '>=' };
const literal = (text: unknown) => String(text).replace(/[\\%_]/g, '\\$&');

const clause = ({ field, operator, value, mode }: CleanedWhere): [sql: string, values: Cell[]] => {
  const name = mode === 'insensitive' ? `lower(${quoted(field)})` : quoted(field);
  const lower = (one: unknown) => (mode === 'insensitive' && typeof one === 'string' ? one.toLowerCase() : one) as Cell;
  if (operator === 'in' || operator === 'not_in') {
    const list = Array.isArray(value) ? value : [value];
    if (!list.length) return [operator === 'in' ? '0' : '1', []];
    return [`${name} ${operator === 'in' ? 'IN' : 'NOT IN'} (${list.map(() => '?').join(', ')})`, list.map(lower)];
  }
  if (operator === 'contains') return [`${name} LIKE ? ESCAPE '\\'`, [`%${literal(lower(value))}%`]];
  if (operator === 'starts_with') return [`${name} LIKE ? ESCAPE '\\'`, [`${literal(lower(value))}%`]];
  if (operator === 'ends_with') return [`${name} LIKE ? ESCAPE '\\'`, [`%${literal(lower(value))}`]];
  if (value === null) return [`${name} IS ${operator === 'ne' ? 'NOT ' : ''}NULL`, []];
  const sign = compare[operator];
  if (!sign) throw new Error(`The operator ${operator} is not supported`);
  return [`${name} ${sign} ?`, [lower(value)]];
};
const filter = (where: CleanedWhere[] | undefined): [sql: string, values: Cell[]] => {
  if (!where?.length) return ['', []];
  const groups = (['AND', 'OR'] as const).map((connector) =>
    where.filter((one) => one.connector === connector).map(clause),
  );
  const parts = groups.flatMap((list, at) =>
    list.length ? [`(${list.map(([sql]) => sql).join(at ? ' OR ' : ' AND ')})`] : [],
  );
  return [` WHERE ${parts.join(' AND ')}`, groups.flat().flatMap(([, values]) => values)];
};
const columns = (select: string[] | undefined) => (select?.length ? select.map(quoted).join(', ') : '*');
const assign = (names: string[]) => names.map((name) => `${quoted(name)} = ?`).join(', ');

export const authAdapter = (db: Db) =>
  createAdapterFactory({
    config: {
      adapterId: 'node-sqlite',
      adapterName: 'SQLite',
      supportsBooleans: false,
      supportsDates: false,
      supportsJSON: false,
      supportsArrays: false,
      transaction: false,
    },
    adapter: () => ({
      async create({ model, data }) {
        const names = Object.keys(data);
        const sql = `INSERT INTO ${quoted(model)} (${names.map(quoted).join(', ')}) VALUES (${names.map(() => '?').join(', ')}) RETURNING *`;
        return db.get(sql, ...(Object.values(data) as Cell[]))!;
      },
      async findOne<T>({ model, where, select }: { model: string; where: CleanedWhere[]; select?: string[] }) {
        const [sql, values] = filter(where);
        return db.get<T>(`SELECT ${columns(select)} FROM ${quoted(model)}${sql} LIMIT 1`, ...values) ?? null;
      },
      async findMany({ model, where, limit, offset, sortBy, select }) {
        const [sql, values] = filter(where);
        const order = sortBy ? ` ORDER BY ${quoted(sortBy.field)} ${sortBy.direction === 'desc' ? 'DESC' : 'ASC'}` : '';
        return db.all(
          `SELECT ${columns(select)} FROM ${quoted(model)}${sql}${order} LIMIT ? OFFSET ?`,
          ...values,
          limit ?? 100,
          offset ?? 0,
        );
      },
      async update<T>({ model, where, update }: { model: string; where: CleanedWhere[]; update: T }) {
        const [sql, values] = filter(where);
        const change = update as Record<string, Cell>;
        if (!sql || !Object.keys(change).length) return null;
        return (
          db.get<T>(
            `UPDATE ${quoted(model)} SET ${assign(Object.keys(change))}${sql} RETURNING *`,
            ...Object.values(change),
            ...values,
          ) ?? null
        );
      },
      async updateMany({ model, where, update }) {
        const [sql, values] = filter(where);
        return db.run(
          `UPDATE ${quoted(model)} SET ${assign(Object.keys(update))}${sql}`,
          ...(Object.values(update) as Cell[]),
          ...values,
        ).changes;
      },
      async delete({ model, where }) {
        const [sql, values] = filter(where);
        if (sql) db.run(`DELETE FROM ${quoted(model)}${sql}`, ...values);
      },
      async deleteMany({ model, where }) {
        const [sql, values] = filter(where);
        return db.run(`DELETE FROM ${quoted(model)}${sql}`, ...values).changes;
      },
      async consumeOne<T>({ model, where }: { model: string; where: CleanedWhere[] }) {
        const [sql, values] = filter(where);
        const name = quoted(model);
        return (
          db.get<T>(`DELETE FROM ${name} WHERE id IN (SELECT id FROM ${name}${sql} LIMIT 1) RETURNING *`, ...values) ??
          null
        );
      },
      async incrementOne<T>({
        model,
        where,
        increment,
        set,
      }: {
        model: string;
        where: CleanedWhere[];
        increment: Record<string, number>;
        set?: Record<string, unknown>;
      }) {
        const [sql, values] = filter(where);
        const name = quoted(model);
        const changes = [
          ...Object.keys(set ?? {}).map((key) => `${quoted(key)} = ?`),
          ...Object.keys(increment).map((key) => `${quoted(key)} = ${quoted(key)} + ?`),
        ];
        return (
          db.get<T>(
            `UPDATE ${name} SET ${changes.join(', ')} WHERE id IN (SELECT id FROM ${name}${sql} LIMIT 1) RETURNING *`,
            ...(Object.values(set ?? {}) as Cell[]),
            ...Object.values(increment),
            ...values,
          ) ?? null
        );
      },
      async count({ model, where }) {
        const [sql, values] = filter(where);
        return db.get<{ count: number }>(`SELECT count(*) AS count FROM ${quoted(model)}${sql}`, ...values)!.count;
      },
    }),
  });
