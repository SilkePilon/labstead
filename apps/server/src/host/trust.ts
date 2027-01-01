import type { Db } from '../core.ts';
import type { Seen, Trust } from './types.ts';

export interface Trusted extends Seen {
  link: string;
  place: string;
  since: number;
}
export interface TrustStore extends Trust {
  list(link: string): Trusted[];
  forget(link: string, place?: string): void;
}

interface Row {
  link: string;
  place: string;
  kind: Seen['kind'];
  fingerprint: string;
  subject: string | null;
  issuer: string | null;
  until: string | null;
  since: number;
}

export function createTrust(db: Db): TrustStore {
  db.migrate([
    {
      id: 'host-1',
      sql: `create table host_trust (
        link text not null,
        place text not null,
        kind text not null,
        fingerprint text not null,
        subject text,
        issuer text,
        until text,
        since integer not null,
        primary key (link, place)
      ) strict`,
    },
  ]);
  return {
    known: (link, place) =>
      db.get<Row>('select * from host_trust where link = ? and place = ?', link, place)?.fingerprint,
    remember: (link, place, seen) => {
      db.run(
        'insert or replace into host_trust (link, place, kind, fingerprint, subject, issuer, until, since) values (?, ?, ?, ?, ?, ?, ?, ?)',
        link,
        place,
        seen.kind,
        seen.fingerprint,
        seen.subject ?? null,
        seen.issuer ?? null,
        seen.until ?? null,
        Date.now(),
      );
    },
    list: (link) =>
      db
        .all<Row>('select * from host_trust where link = ? order by place', link)
        .map(({ subject, issuer, until, ...row }) => ({
          ...row,
          ...(subject ? { subject } : {}),
          ...(issuer ? { issuer } : {}),
          ...(until ? { until } : {}),
        })),
    forget: (link, place) => {
      if (place === undefined) db.run('delete from host_trust where link = ?', link);
      else db.run('delete from host_trust where link = ? and place = ?', link, place);
    },
  };
}
