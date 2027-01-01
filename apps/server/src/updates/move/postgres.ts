import { randomBytes } from 'node:crypto';
import { type Ask, Halt, type Hands, must } from './hands.ts';
import * as scripts from './postgres-scripts.ts';

export interface Extension {
  name: string;
  version: string;
}
export interface PostgresFacts {
  version: number;
  folder: string;
  super: boolean;
  tablespaces: number;
  slots: number;
  prepared: number;
  standby: boolean;
  preload: string;
  encoding: string;
  collate: string;
  ctype: string;
  locale: Record<string, unknown>;
  databases: { name: string; size: number }[];
  extensions: Extension[];
  subscriptions: number;
  owner: number;
  mount: string;
  free: number;
}
export interface Copied {
  folder: string;
  databases: number;
  tables: number;
  rows: number;
  skipped: string[];
}
export interface Copying {
  step(text: string, done?: number): void;
}

const room = 512 * 1024 * 1024;
const own = new Map([['timescaledb', 'TimescaleDB needs its own steps for a new major version']]);
const builtin = new Set(['plpgsql']);
const majorOf = (version: number) => Math.floor(version / 10_000);
const named = (out: string, word: string) =>
  out.split('\n').flatMap((line) => (line.startsWith(`${word} `) ? [line.slice(word.length + 1)] : []));

export const readFacts = (out: string): PostgresFacts => {
  const lines = out.trim().split('\n');
  const [first, ...more] = lines.filter((line) => line.startsWith('{')).map((line) => JSON.parse(line));
  const one = (word: string) => named(out, word)[0] ?? '';
  const all = new Map<string, Extension>();
  for (const { extensions } of more as { extensions: Extension[] }[])
    for (const one of extensions) all.set(one.name, one);
  return {
    ...first,
    extensions: [...all.values()].filter(({ name }) => !builtin.has(name)),
    subscriptions: more.reduce((sum, { subscriptions }) => sum + Number(subscriptions), 0),
    owner: Number(one('owner')),
    mount: one('mount'),
    free: Number(one('free')) * 1024,
  };
};
export const lookInside = async (hands: Pick<Hands, 'inside'>): Promise<PostgresFacts> => {
  const { code, out, err } = await hands.inside(scripts.look);
  if (code !== 0) {
    if (/bash.*not found|no PGDATA|psql.*not found/.test(err))
      throw new Halt('This image is not based on the official Postgres image');
    throw new Halt('The database could not be read', err.trim().slice(0, 300));
  }
  return readFacts(out);
};
export const sizeOf = ({ databases }: PostgresFacts) => databases.reduce((sum, { size }) => sum + size, 0);

export const roomFor = (facts: PostgresFacts) => Math.round(sizeOf(facts) * 1.2) + room;

export const obstacleOf = (facts: PostgresFacts): string | undefined => {
  if (!facts.super) return 'The user of the database is not an administrator';
  if (facts.standby) return 'This server is a standby copy. Update the main server';
  if (facts.slots || facts.subscriptions) return 'Replication is in use. Move this database by hand';
  if (facts.tablespaces) return 'Data lies in extra tablespaces. Move this database by hand';
  if (facts.prepared) return 'A prepared transaction is open. Finish it first';
  if (facts.mount === '/' || !facts.mount) return 'The data is not on a volume';
  const special = facts.extensions.find(({ name }) => own.has(name));
  if (special) return own.get(special.name);
  if (facts.free < roomFor(facts)) return 'Not enough free space for a second copy of the data';
  return undefined;
};

const initOf = ({ encoding, collate, ctype, locale }: PostgresFacts) => {
  const provider = { i: 'icu', b: 'builtin' }[String(locale.datlocprovider)];
  const detail = String(locale.datlocale ?? locale.daticulocale ?? '');
  return [
    `--encoding=${encoding}`,
    `--lc-collate=${collate}`,
    `--lc-ctype=${ctype}`,
    ...(provider && detail
      ? [`--locale-provider=${provider}`, `--${provider === 'icu' ? 'icu' : 'builtin'}-locale=${detail}`]
      : []),
  ].join(' ');
};
const preloadOf = ({ preload }: PostgresFacts) =>
  preload
    .split(',')
    .map((name) => name.trim().replace(/^.*\//, '').replace(/\.so$/, '').replaceAll(/["']/g, ''))
    .filter(Boolean);

export const differences = (before: string, after: string): string[] => {
  const lines = new Set(after.trim().split('\n'));
  return before
    .trim()
    .split('\n')
    .filter((line) => !lines.has(line));
};

export const copyPostgres = async (hands: Hands, image: string, major: number, { step }: Copying): Promise<Copied> => {
  step('Checking the database…');
  const facts = await lookInside(hands);
  const obstacle = obstacleOf(facts);
  if (obstacle) throw new Halt(obstacle);
  if (majorOf(facts.version) >= major) throw new Halt(`Version ${majorOf(facts.version)} is installed already`);
  const password = randomBytes(24).toString('hex');
  const preload = preloadOf(facts);

  step('Starting the new server…');
  const { host } = await hands.open(image);
  let shut = false;
  let folder = '';
  try {
    const tools = await must('The new image', hands.beside(scripts.toolbox));
    const version = Number(named(tools, 'version')[0]);
    if (version !== major) throw new Halt(`The new image contains version ${version}, not ${major}`);
    const offered = new Set(named(tools, 'extension'));
    const lost = facts.extensions.filter(({ name }) => !offered.has(name)).map(({ name }) => name);
    if (lost.length) throw new Halt(`The new image does not contain the extension ${lost.join(', ')}`);
    const libraries = new Set(named(tools, 'library'));
    const gone = preload.filter((name) => !libraries.has(name));
    if (gone.length) throw new Halt(`The new image does not contain the library ${gone.join(', ')}`);
    if (Number(named(tools, 'owner')[0]) !== facts.owner)
      throw new Halt('The new image runs as another user, which cannot read the volume');

    const wanted = { FOLDER: `${facts.mount}/pg${major}` };
    folder = (await must('Choosing a folder', hands.beside(scripts.freeFolder, { env: wanted }))).trim();
    const env = {
      OLD_HOST: host,
      FOLDER: folder,
      PRELOAD: preload.join(','),
      INIT: initOf(facts),
      [scripts.PASSWORD]: password,
    };
    const beside = (what: string, script: string, more: Partial<Ask> & { database?: string } = {}) => {
      const { database, ...ask } = more;
      return must(
        what,
        hands.beside(script, { minutes: 360, ...ask, env: { ...env, ...(database && { DATABASE: database }) } }),
      );
    };
    const rules = await must('Reading the access rules', hands.inside(scripts.readRules));
    await beside('Creating the new database', scripts.prepareNew);

    step('Closing the database…');
    shut = true;
    await must('Closing the database', hands.inside(scripts.shutDoor, { env: { [scripts.PASSWORD]: password } }));
    const born = (await must('The old server', hands.inside(scripts.startedAt))).trim();
    await beside('Copying the users', scripts.copyRoles);
    const total = sizeOf(facts) || 1;
    let done = 0;
    for (const { name, size } of facts.databases) {
      step(`Copying ${name}…`, (done / total) * 0.7);
      await beside(`Copying ${name}`, scripts.copyDatabase, { database: name });
      done += size;
    }
    let tables = 0;
    let rows = 0;
    done = 0;
    for (const { name, size } of facts.databases) {
      step(`Comparing ${name}…`, 0.7 + (done / total) * 0.25);
      const [before, after] = await Promise.all([
        beside(`Counting ${name}`, scripts.countOld, { database: name }),
        beside(`Counting the copy of ${name}`, scripts.countNew, { database: name }),
      ]);
      const [different] = [...differences(before, after), ...differences(after, before)];
      if (different) throw new Halt(`The copy of ${name} is not the same`, different.split('|')[0]);
      for (const line of before.split('\n')) {
        if (!line.startsWith('table ')) continue;
        tables++;
        rows += Number(line.split('|').at(-2));
      }
      done += size;
    }
    step('Finishing the copy…', 0.95);
    const skipped = named(await beside('Copying the settings', scripts.copySettings, { input: rules }), 'skipped');
    await beside('Finishing the copy', scripts.finishNew);
    if ((await must('The old server', hands.inside(scripts.startedAt))).trim() !== born)
      throw new Halt('The old server was restarted during the copy. Try again');
    await must('The old server', hands.inside(scripts.leaveClosed));
    await hands.close();
    return { folder, databases: facts.databases.length, tables, rows, skipped };
  } catch (fault) {
    if (shut) await hands.inside(scripts.openDoor).catch(() => undefined);
    if (folder) await hands.beside(scripts.dropNew, { env: { FOLDER: folder } }).catch(() => undefined);
    await hands.close().catch(() => undefined);
    throw fault;
  }
};

export const reopen = (hands: Pick<Hands, 'inside'>) => must('Opening the database', hands.inside(scripts.openDoor));
export const confirm = async (hands: Pick<Hands, 'inside'>, major: number, folder: string) => {
  const [version, place] = (await must('The new server', hands.inside(scripts.whoRuns))).trim().split(' ');
  if (majorOf(Number(version)) !== major || place !== folder)
    throw new Halt('The new server does not use the copied data', `${version} ${place}`);
  await hands.inside(scripts.unmark);
};
