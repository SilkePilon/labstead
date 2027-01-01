import type { Db, SeriesId } from '../core.ts';

export interface Row extends SeriesId {
  row: number;
  series: number;
  counter?: boolean;
  seen: number;
  keep: number;
  last: number;
}
interface Named {
  id: number;
  seen: number;
  keep: number;
}

const textOf = ({ kind, id, field }: SeriesId) => `${kind}\n${id}\n${field}`;

export class Names {
  readonly rows: (Row | null)[] = [];
  private readonly db: Db;
  private readonly byText = new Map<string, Row>();
  private readonly free: number[] = [];

  constructor(db: Db) {
    this.db = db;
  }
  get size() {
    return this.byText.size;
  }
  active(of: SeriesId) {
    return this.byText.get(textOf(of));
  }
  find(of: SeriesId): { series: number; keep: number } | undefined {
    const active = this.active(of);
    if (active) return active;
    const stored = this.stored(of);
    return stored && { series: stored.id, keep: stored.keep };
  }
  private stored({ kind, id, field }: SeriesId) {
    return this.db.get<Named>(
      'SELECT id, seen, keep FROM series_names WHERE kind = ? AND item = ? AND field = ?',
      kind,
      id,
      field,
    );
  }
  make({ kind, id, field }: SeriesId, day: number) {
    return (
      this.stored({ kind, id, field }) ??
      this.db.get<Named>(
        'INSERT INTO series_names (kind, item, field, seen) VALUES (?, ?, ?, ?) RETURNING id, seen, keep',
        kind,
        id,
        field,
        day,
      )!
    );
  }
  open(of: SeriesId, day: number) {
    const known = this.active(of);
    if (known) return known;
    return this.place({ kind: of.kind, id: of.id, field: of.field }, this.make(of, day));
  }
  private place(of: SeriesId, { id: series, seen, keep }: Named) {
    const row: Row = { ...of, row: this.free.pop() ?? this.rows.length, series, seen, keep, last: Number.NaN };
    this.rows[row.row] = row;
    this.byText.set(textOf(of), row);
    return row;
  }
  restore(series: number) {
    const stored = this.db.get<SeriesId & Omit<Named, 'id'>>(
      'SELECT kind, item AS id, field, seen, keep FROM series_names WHERE id = ?',
      series,
    );
    return (
      stored &&
      (this.active(stored) ??
        this.place({ kind: stored.kind, id: stored.id, field: stored.field }, { ...stored, id: series }))
    );
  }
  close(row: Row) {
    this.byText.delete(textOf(row));
    this.rows[row.row] = null;
    this.free.push(row.row);
  }
  touch(row: Row, day: number, keep: number) {
    row.seen = day;
    row.keep = keep;
    this.db.run('UPDATE series_names SET seen = ?, keep = ? WHERE id = ?', day, keep, row.series);
  }
  seenSince(day: number) {
    return this.db
      .all<{ id: number }>('SELECT id FROM series_names WHERE seen >= ? ORDER BY id', day)
      .map(({ id }) => id);
  }
}
