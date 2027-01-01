import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readConfig, unknownNames } from '../src/config.ts';
import { openDb, prepareFolder } from '../src/db/index.ts';
import { keptBy } from '../src/db/kept.ts';
import { createLimits } from '../src/http/limits.ts';
import { createLog } from '../src/log.ts';
import { createSecrets } from '../src/secrets/index.ts';
import { folder } from './kit/server.ts';

let root: string;
beforeEach(() => {
  root = folder();
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('config', () => {
  it('has defaults', () => {
    expect(readConfig({})).toMatchObject({ port: 7456, logLevel: 'info', url: null, demo: null, offline: false });
  });
  it('chooses the home of the demo', () => {
    const demo = (value: string) => readConfig({ LABSTEAD_DEMO: value }).demo;
    expect(['1', 'on', 'home', 'Cluster', 'off'].map(demo)).toEqual(['home', 'home', 'home', 'cluster', null]);
    expect(() => demo('castle')).toThrow('"castle" must be on, off, home or cluster');
  });
  it('names every mistake at once', () => {
    const read = () =>
      readConfig({
        LABSTEAD_PORT: 'abc',
        LABSTEAD_LOG: 'loud',
        LABSTEAD_PROXIES: '10.0.0.0/99',
        LABSTEAD_DEMO: 'maybe',
        LABSTEAD_SECRET: 'short',
      });
    for (const name of ['PORT', 'LOG', 'PROXIES', 'DEMO', 'SECRET']) expect(read).toThrow(`LABSTEAD_${name}: `);
  });
  it('reads values from files', () => {
    const path = join(root, 'secret');
    writeFileSync(path, 'a-long-enough-secret\n');
    expect(readConfig({ LABSTEAD_SECRET_FILE: path }).secret).toBe('a-long-enough-secret');
    expect(() => readConfig({ LABSTEAD_URL_FILE: join(root, 'none') })).toThrow('LABSTEAD_URL: ');
  });
  it('keeps a path in the address and points at unknown names', () => {
    expect(readConfig({ LABSTEAD_URL: 'https://example.com/labstead/' }).url).toBe('https://example.com/labstead');
    expect(unknownNames({ LABSTEAD_PROT: '1', LABSTEAD_SECRET_FILE: 'x', HOME: '/' })).toEqual(['LABSTEAD_PROT']);
  });
});

describe('log', () => {
  it('reads well and hides secrets', () => {
    const lines: string[] = [];
    const log = createLog('info', (line) => lines.push(line))('test');
    log.debug('not shown');
    log.info('Connected', {
      host: 'nas',
      password: 'hunter2',
      nested: { apiKey: 'abc', port: 1 },
      url: 'http://alex:hunter2@nas/?token=abc123',
    });
    log.warn('Sent Bearer abcdefghijklmnop');
    const text = lines.join('');
    expect(text).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d INFO {2}test {6}Connected host=nas password=\[hidden\]/);
    for (const secret of ['hunter2', 'abc123', 'abcdefghijklmnop', '"abc"', 'not shown'])
      expect(text).not.toContain(secret);
  });
});

describe('database', () => {
  const first = { id: 'things-1', sql: 'CREATE TABLE things (id INTEGER PRIMARY KEY, name TEXT);' };
  it('runs every migration once and keeps data', () => {
    const path = join(root, 'a.db');
    const db = openDb(path);
    db.migrate([first]);
    db.run('INSERT INTO things (name) VALUES (?)', 'one');
    db.settle('1.0.0');
    db.close();
    db.close();
    const again = openDb(path);
    again.migrate([first, { id: 'things-2', sql: 'ALTER TABLE things ADD COLUMN size INTEGER;' }]);
    expect(again.all('SELECT * FROM things')).toEqual([{ id: 1, name: 'one', size: null }]);
    expect(again.get<{ journal_mode: string }>('PRAGMA journal_mode')!.journal_mode).toBe('wal');
    expect(existsSync(path)).toBe(true);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    again.close();
  });
  it('undoes all migrations of a part when one fails', () => {
    const db = openDb(join(root, 'a.db'));
    expect(() => db.migrate([first, { id: 'things-2', sql: 'CREATE TABLE broken (' }])).toThrow('things-2');
    expect(db.get("SELECT 1 FROM sqlite_master WHERE name = 'things'")).toBeUndefined();
    db.close();
  });
  it('nests batches', () => {
    const db = openDb(join(root, 'a.db'));
    db.migrate([first]);
    db.batch(() => {
      db.run("INSERT INTO things (name) VALUES ('kept')");
      expect(() =>
        db.batch(() => {
          db.run("INSERT INTO things (name) VALUES ('lost')");
          throw new Error('stop');
        }),
      ).toThrow('stop');
    });
    expect(db.all('SELECT name FROM things')).toEqual([{ name: 'kept' }]);
    db.close();
  });
  it('refuses data from a newer version', () => {
    const path = join(root, 'a.db');
    const db = openDb(path);
    db.migrate([first, { id: 'future-1', sql: 'CREATE TABLE future (id INTEGER);' }]);
    db.settle('9.0.0');
    db.close();
    const old = openDb(path);
    old.migrate([first]);
    expect(() => old.settle('1.0.0')).toThrow('last used by Labstead 9.0.0, which is newer than this version (1.0.0)');
    old.close();
  });
  it('explains a folder or file that can not be used', () => {
    const shut = join(root, 'shut');
    mkdirSync(shut, { mode: 0o500 });
    if (process.getuid?.() !== 0) expect(() => prepareFolder(shut)).toThrow(/is not writable .* chown -R/);
    chmodSync(shut, 0o700);
    writeFileSync(join(root, 'bad.db'), 'this is not a database at all, '.repeat(50));
    expect(() => openDb(join(root, 'bad.db'))).toThrow('is damaged');
  });
  it('sees when the data folder is lost with the container', () => {
    const at = (line: string) => keptBy(`1 0 0:1 / / rw - overlay overlay rw\n${line}`, '/data');
    expect(at('')).toBe(false);
    expect(at('2 1 8:1 /home/alex/data /data rw - ext4 /dev/sda1 rw')).toBe(true);
    expect(at('2 1 8:1 /var/lib/docker/volumes/labstead/_data /data rw - ext4 /dev/sda1 rw')).toBe(true);
    expect(at(`2 1 8:1 /var/lib/docker/volumes/${'a'.repeat(64)}/_data /data rw - ext4 /dev/sda1 rw`)).toBe(false);
    expect(at('2 1 0:9 / /data rw - tmpfs tmpfs rw')).toBe(false);
  });
});

describe('secrets', () => {
  it('opens what it sealed, also after a restart', () => {
    const sealed = createSecrets(root, null).seal('päss wörd');
    expect(sealed).toMatch(/^v1\./);
    expect(createSecrets(root, null).open(sealed)).toBe('päss wörd');
    expect(statSync(join(root, 'secret.key')).mode & 0o777).toBe(0o600);
    expect(readFileSync(join(root, 'secret.key'), 'utf8').trim()).toHaveLength(43);
  });
  it('never makes the same text twice', () => {
    const secrets = createSecrets(root, 'a secret of sixteen');
    expect(secrets.seal('same')).not.toBe(secrets.seal('same'));
    expect(existsSync(join(root, 'secret.key'))).toBe(false);
  });
  it('says so when the key is another one or the text was changed', () => {
    const sealed = createSecrets(root, 'a secret of sixteen').seal('text');
    expect(() => createSecrets(root, 'another secret of it').open(sealed)).toThrow('encrypted with another key');
    const parts = sealed.split('.');
    parts[3] = `${parts[3]!.startsWith('A') ? 'B' : 'A'}${parts[3]!.slice(1)}`;
    expect(() => createSecrets(root, 'a secret of sixteen').open(parts.join('.'))).toThrow('changed or is damaged');
    expect(() => createSecrets(root, 'a secret of sixteen').open('plain')).toThrow('not an encrypted value');
  });
  it('stops on a damaged key file', () => {
    writeFileSync(join(root, 'secret.key'), 'abc');
    expect(() => createSecrets(root, null)).toThrow('the file is damaged');
  });
});

describe('limits', () => {
  it('opens again after the window', () => {
    let time = 0;
    const limits = createLimits(() => time);
    limits.take('a', 2, 60_000);
    limits.take('a', 2, 60_000);
    expect(() => limits.take('a', 2, 60_000)).toThrow('Try again in 60 seconds');
    limits.take('b', 2, 60_000);
    time = 60_001;
    limits.take('a', 2, 60_000);
  });
});
