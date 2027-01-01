import { Halt, type Hands, must } from './hands.ts';
import * as scripts from './maria-scripts.ts';

export interface MariaFacts {
  version: number[];
  maria: boolean;
  size: number;
  free: number;
  native: number;
  replica: boolean;
  tables: string[];
}
type Inside = Pick<Hands, 'inside'>;

const rows = (out: string) => out.split('\n').map((line) => line.split('\t'));
const tablesIn = (out: string) =>
  rows(out).flatMap(([word, space, name]) => (word === 'table' ? [`${space}.${name}`] : []));
const one = (out: string, word: string) => rows(out).find(([first]) => first === word)?.[1] ?? '';

export const readFacts = (out: string): MariaFacts => {
  const version = one(out, 'version');
  return {
    version: (/^\d+(\.\d+)*/.exec(version)?.[0] ?? '').split('.').map(Number),
    maria: /mariadb/i.test(version),
    size: Number(one(out, 'size')),
    free: Number(one(out, 'free')) * 1024,
    native: Number(one(out, 'native')),
    replica: one(out, 'replica') !== '',
    tables: tablesIn(out),
  };
};
export const lookInside = async (hands: Inside): Promise<MariaFacts> => {
  const { code, out, err } = await hands.inside(scripts.look);
  if (code === 0) return readFacts(out);
  if (/Access denied/i.test(err)) throw new Halt('The password of the user root is not known here');
  throw new Halt('The database could not be read', err.trim().slice(0, 300));
};

const series = ([major = 0, minor = 0]: readonly number[]) => (major >= 9 ? `${major}` : `${major}.${minor}`);
const following: Record<string, string> = { '5.7': '8.0', '8.0': '8.4', '8.4': '9' };
export const obstacleOf = (
  { version, maria, native, replica, free }: MariaFacts,
  to: readonly number[],
): string | undefined => {
  if (replica) return 'Replication is in use. Update this database by hand';
  if (free < 256 * 1024 * 1024) return 'Not enough free space for the upgrade';
  if (maria) return undefined;
  const next = following[series(version)];
  if (series(version) !== series(to) && next !== series(to))
    return next ? `MySQL ${next} has to be installed first` : 'The way to this version is not known here';
  if (to[0]! >= 9 && native)
    return `${native} ${native === 1 ? 'user signs' : 'users sign'} in with mysql_native_password, which MySQL 9 no longer has`;
  return undefined;
};

export const settle = (hands: Inside) =>
  must('Writing everything to disk', hands.inside(scripts.settle, { minutes: 5 }));
export const release = (hands: Inside) => must('Opening the database', hands.inside(scripts.release));
export const confirm = async (hands: Inside, before: readonly string[], to: readonly number[]) => {
  const out = await must('The check of the database', hands.inside(scripts.check, { minutes: 60 }));
  const facts = (/^\d+(\.\d+)*/.exec(one(out, 'version'))?.[0] ?? '').split('.').map(Number);
  if (to.some((number, i) => facts[i] !== number)) throw new Halt('The new server does not run yet', facts.join('.'));
  const now = new Set(tablesIn(out));
  const lost = before.filter((name) => !now.has(name));
  if (lost.length)
    throw new Halt(
      `${lost.length} ${lost.length === 1 ? 'table is' : 'tables are'} missing after the upgrade`,
      lost[0],
    );
  return now.size;
};
