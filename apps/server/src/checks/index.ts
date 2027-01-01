import { randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { OwnCheck } from '@labstead/protocol';
import { app as appKind } from '@labstead/sdk';
import type { Checks, Core, Module, OwnAction } from '../core.ts';
import { Problem } from '../problem.ts';
import { product } from '../product.ts';
import { createCertificates, type readCertificate } from './certificates.ts';
import { createExposure, type Dial } from './exposure.ts';
import { createIncidents } from './incidents.ts';
import { createInternet } from './internet.ts';
import { type Probe, probe as realProbe, type Target } from './probe.ts';
import { createRunner, type Wanted } from './runner.ts';
import { checkTarget, isPrivate, targetsOf } from './target.ts';

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const REVIEW = 2000;
const SHORTEST = 20_000;
const MOST_OWN = 500;

const migrations = [
  {
    id: 'checks-1',
    sql: `
      CREATE TABLE checks_targets (
        id TEXT PRIMARY KEY, target TEXT NOT NULL, status INTEGER, created INTEGER NOT NULL, since INTEGER NOT NULL
      ) WITHOUT ROWID;
      CREATE TABLE checks_own (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, target TEXT NOT NULL, every INTEGER NOT NULL, added INTEGER NOT NULL
      ) WITHOUT ROWID;
      CREATE TABLE checks_paused (id TEXT PRIMARY KEY) WITHOUT ROWID;
      CREATE TABLE checks_incidents (
        id INTEGER PRIMARY KEY, subject TEXT NOT NULL, name TEXT NOT NULL, app TEXT,
        start INTEGER NOT NULL, ended INTEGER, reason TEXT
      );
      CREATE INDEX checks_incident_subject ON checks_incidents (subject, ended);
    `,
  },
];

export interface ChecksPart extends Checks {
  module: Module;
}
export interface Tools {
  probe?: Probe;
  certificate?: typeof readCertificate;
  dial?: Dial;
}

export const createChecks = (core: Core, { probe = realProbe, certificate, dial }: Tools = {}): ChecksPart => {
  core.db.migrate(migrations);
  const incidents = createIncidents(core);
  const internet = createInternet(core, probe, incidents);
  const certificates = createCertificates(core, certificate);
  const exposure = createExposure(core, dial);
  const excused = async ({ host }: Target) => {
    const address = isIP(host) ? host : (await lookup(host).catch(() => null))?.address;
    return (!address || !isPrivate(address)) && (await internet.isGone());
  };
  const runner = createRunner(core, probe, incidents, excused);
  const paused = new Set(core.db.all<{ id: string }>('SELECT id FROM checks_paused').map(({ id }) => id));
  const list = () => core.db.all<OwnCheck>('SELECT id, name, target, every FROM checks_own ORDER BY added');
  let waiting: NodeJS.Timeout | undefined;

  const review = () => {
    waiting = undefined;
    const wanted = new Map<string, Wanted>();
    const covered = new Set(
      core.items
        .all('check')
        .flatMap(({ app, from }) => (app && from.some(({ plugin }) => plugin !== product.id) ? [app] : [])),
    );
    for (const app of core.items.all(appKind)) {
      const id = `app-${app.id}`;
      const targets = targetsOf(app).filter(({ host }) => !core.config.offline || !isIP(host) || isPrivate(host));
      if (covered.has(app.id) || (!targets.length && !runner.ids().includes(id))) continue;
      wanted.set(id, {
        ...{ id, name: app.name, app: app.id, logo: app.logo, link: app.link, targets, every: MINUTE },
        paused: app.state === 'stopped' || paused.has(id),
      });
    }
    for (const { id, name, target, every } of list())
      wanted.set(id, { id, name, targets: checkTarget(target), every, paused: paused.has(id), sure: true });
    for (const id of runner.ids()) if (!wanted.has(id)) runner.remove(id);
    for (const check of wanted.values()) runner.put(check);
  };
  const later = () => {
    waiting ??= setTimeout(review, REVIEW).unref();
  };
  const need = (id: string) => {
    const found =
      runner.ids().find((one) => one === id) ??
      core.items.one('check', id)?.from.find(({ plugin }) => plugin === product.id)?.id;
    if (!found) throw new Problem(404, 'check', 'This check no longer exists');
    return found;
  };

  const ownId = (id: string) => {
    const found = list().some((one) => one.id === id) ? id : need(id);
    if (!list().some((one) => one.id === found))
      throw new Problem(409, 'check', 'The check of an app can not be changed, only paused');
    return found;
  };
  const rest = (id: string, now: boolean) => {
    if (now) paused.add(id);
    else paused.delete(id);
    core.db.run(
      now ? 'INSERT OR IGNORE INTO checks_paused (id) VALUES (?)' : 'DELETE FROM checks_paused WHERE id = ?',
      id,
    );
  };

  const stops: (() => void)[] = [];
  const every = (time: number, run: () => void) => {
    const interval = setInterval(run, time).unref();
    stops.push(() => clearInterval(interval));
  };
  const active = { state: ['running', 'starting', 'down'] };
  const actions: OwnAction[] = [
    { on: 'check', id: 'run', when: active, run: ({ item }) => part.run(item.id) },
    { on: 'check', id: 'pause', when: active, run: ({ item }) => part.pause(item.id, true) },
    { on: 'check', id: 'resume', when: { state: ['stopped'] }, run: ({ item }) => part.pause(item.id, false) },
  ];
  const part: ChecksPart = {
    list,
    save({ id: given, name, target, every: wait = MINUTE, paused: resting }) {
      checkTarget(target);
      const id = given && ownId(given);
      if (!id && list().length >= MOST_OWN) throw new Problem(409, 'checks', `There can be at most ${MOST_OWN} checks`);
      const check = {
        id: id ?? `own-${randomUUID().slice(0, 8)}`,
        name: name.trim() || target,
        target: target.trim(),
        every: Math.max(SHORTEST, wait),
      };
      const old = list().find((one) => one.id === check.id);
      if (old && old.target !== check.target) {
        runner.remove(check.id);
        runner.forget(check.id);
      }
      core.db.run(
        'INSERT INTO checks_own (id, name, target, every, added) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, target = excluded.target, every = excluded.every',
        ...[check.id, check.name, check.target, check.every, Date.now()],
      );
      if (resting !== undefined) rest(check.id, resting);
      review();
      return check;
    },
    remove(id) {
      const found = ownId(id);
      core.db.run('DELETE FROM checks_own WHERE id = ?', found);
      rest(found, false);
      runner.remove(found);
      runner.forget(found);
    },
    pause(id, now) {
      rest(need(id), now);
      review();
    },
    run: (id) => runner.now(need(id)),
    module: {
      name: 'checks',
      start() {
        core.tasks.offer(actions);
        core.api.handle({
          'checks.save': (check) => part.save(check),
          'checks.remove': ({ id }) => part.remove(id),
          'checks.pause': ({ id, paused: now }) => part.pause(id, now),
          'checks.run': ({ id }) => part.run(id),
        });
        if (core.config.demo) return;
        incidents.publish();
        runner.start();
        later();
        if (!core.config.offline) internet.start();
        stops.push(
          core.bus.on('items', ({ kind, set, gone }) => {
            if (
              kind === 'app' ||
              (kind === 'check' &&
                (gone.length || set.some(({ from }) => from.some(({ plugin }) => plugin !== product.id))))
            )
              later();
          }),
        );
        every(MINUTE, () => void certificates.work());
        if (!core.config.offline) every(MINUTE, () => void exposure.work());
        every(DAY / 4, () => incidents.clean());
      },
      stop() {
        for (const stop of stops.splice(0)) stop();
        clearTimeout(waiting);
        runner.stop();
        internet.stop();
      },
    },
  };
  return part;
};
