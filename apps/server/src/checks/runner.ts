import type { Core } from '../core.ts';
import { product } from '../product.ts';
import type { Incidents } from './incidents.ts';
import { type Answer, NO_NAME, type Probe, type Target } from './probe.ts';
import { behindProxy, parse, textOf } from './target.ts';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const LOOK_AGAIN = [5 * SECOND, 15 * SECOND];
const WHILE_DOWN = 30 * SECOND;
const GUESS = -1;
const LEARN_AGAIN = [MINUTE, 2 * MINUTE, 5 * MINUTE, 15 * MINUTE, 60 * MINUTE];
const AT_ONCE = 8;
const WAIT_FOR_WEB = 3;
const JITTER = 0.1;

export interface Wanted {
  id: string;
  name: string;
  app?: string;
  logo?: string;
  link?: string;
  targets: Target[];
  every: number;
  paused: boolean;
  sure?: boolean;
}
interface Chosen {
  target: Target;
  status: number | null;
}
interface Check extends Wanted {
  chosen?: Chosen;
  created: number;
  next: number;
  busy: boolean;
  fails: number;
  failing?: number;
  tries: number;
  down: boolean;
  since: number;
  shown: boolean;
  asked: (() => void)[];
}
interface Stored {
  id: string;
  target: string;
  status: number | null;
  created: number;
  since: number;
}

export const createRunner = (
  core: Core,
  probe: Probe,
  incidents: Incidents,
  excused: (target: Target) => Promise<boolean>,
) => {
  const checks = new Map<string, Check>();
  let timer: NodeJS.Timeout | undefined;
  let running = 0;
  let stopped = true;

  const apply = (check: Check, items: object[]) =>
    core.items.apply({
      ...{ plugin: product.id, connection: 'checks', collector: check.id, details: false, final: true },
      items: { check: items as never },
    });
  const show = (check: Check, answer?: Answer) => {
    if (!check.chosen) return;
    const { target } = check.chosen;
    check.shown = true;
    apply(check, [
      {
        ...{ id: check.id, name: check.name, up: check.down ? 0 : 100, since: check.since, createdAt: check.created },
        ...{ state: check.paused ? 'stopped' : check.down ? 'down' : 'running', checkedAt: Date.now() },
        ...{ type: target.way === 'tcp' ? 'tcp' : 'http', target: textOf(target) },
        ...(check.app && { app: check.app }),
        ...(check.logo && { logo: check.logo }),
        ...(check.link && { link: check.link }),
        ...(answer?.ok && { responseTime: Math.round(answer.time * 10) / 10 }),
        ...(check.down && answer?.problem && { problem: answer.problem }),
      },
    ]);
  };
  const choose = (check: Check, target: Target, status: number | null) => {
    if (!check.chosen) check.created = Date.now();
    check.chosen = { target, status };
    core.db.run(
      'INSERT OR REPLACE INTO checks_targets (id, target, status, created, since) VALUES (?, ?, ?, ?, ?)',
      ...[check.id, textOf(target), status, check.created, check.since],
    );
  };
  const judged = ({ target, status: first }: Chosen, answer: Answer): Answer =>
    answer.ok && answer.status === 404 && first !== null && first < 400 && behindProxy(target)
      ? { ...answer, ok: false, problem: `HTTP ${answer.status}` }
      : answer;

  const learn = async (check: Check) => {
    let problem: Answer = { ok: false, time: 0, problem: 'No answer' };
    let second: { target: Target; answer: Answer } | undefined;
    let broken = false;
    for (const target of check.targets) {
      if (second && (target.way !== 'https' || target.port !== second.target.port)) break;
      if (target.way === 'tcp' && broken && check.tries < WAIT_FOR_WEB) break;
      const answer = await probe(target);
      broken ||= (answer.status ?? 0) >= 500;
      if (answer.ok && answer.status === 400 && target.way === 'http') second = { target, answer };
      else if (answer.ok) return { target, answer };
      else problem = answer;
    }
    return second ?? { target: undefined, answer: problem };
  };
  const look = async (check: Check): Promise<Answer | null> => {
    const { chosen } = check;
    const known =
      chosen && (!check.targets.length || check.targets.some((target) => textOf(target) === textOf(chosen.target)));
    if (chosen && known && chosen.status !== GUESS) return judged(chosen, await probe(chosen.target));
    const { target, answer } = await learn(check);
    if (!target) {
      if (!chosen && check.sure) choose(check, check.targets[0]!, GUESS);
      return check.chosen ? answer : null;
    }
    if (checks.get(check.id) === check) choose(check, target, answer.status ?? null);
    return answer;
  };

  const isInside = ({ link, sure }: Check, { target }: Chosen) => !sure && target.host !== (link && parse(link)?.host);
  const release = (check: Check) => {
    if (check.down) incidents.close(check.id, Date.now());
    if (check.shown) apply(check, []);
    core.db.run('DELETE FROM checks_targets WHERE id = ?', check.id);
    const fresh = { chosen: undefined, down: false, shown: false, fails: 0, failing: undefined, tries: 0 };
    Object.assign(check, fresh, { since: Date.now() });
    plan(check, 2 * SECOND);
  };
  const plan = (check: Check, wait: number) => {
    check.next = Date.now() + wait * (1 - JITTER + Math.random() * 2 * JITTER);
  };
  const take = async (check: Check, answer: Answer | null) => {
    const now = Date.now();
    if (!answer) {
      plan(check, LEARN_AGAIN[Math.min(check.tries++, LEARN_AGAIN.length - 1)]!);
      return;
    }
    if (answer.ok) {
      if (check.down) {
        check.down = false;
        check.since = now;
        incidents.close(check.id, now);
        core.db.run('UPDATE checks_targets SET since = ? WHERE id = ?', now, check.id);
      }
      Object.assign(check, { fails: 0, failing: undefined, tries: 0 });
      plan(check, check.every);
      show(check, answer);
      return;
    }
    if (answer.problem === NO_NAME && check.chosen && isInside(check, check.chosen)) return release(check);
    if (check.chosen && (await excused(check.chosen.target))) {
      Object.assign(check, { fails: 0, failing: undefined });
      plan(check, check.every);
      return;
    }
    check.failing ??= now;
    const wait = check.down ? undefined : LOOK_AGAIN[check.fails++];
    if (wait !== undefined) {
      plan(check, wait);
      return;
    }
    if (!check.down) {
      check.down = true;
      check.since = check.failing;
      incidents.open(check.id, { name: check.name, app: check.app, start: check.failing, reason: answer.problem });
    }
    plan(check, Math.min(check.every, WHILE_DOWN));
    show(check, answer);
  };
  const run = async (check: Check) => {
    check.busy = true;
    running++;
    try {
      const answer = await look(check);
      if (checks.get(check.id) === check && !check.paused && !stopped) await take(check, answer);
    } catch (error) {
      core.log('checks').error('A check failed', { check: check.name, error });
      plan(check, check.every);
    } finally {
      check.busy = false;
      running--;
      for (const done of check.asked.splice(0)) done();
      wake();
    }
  };
  const wake = () => {
    clearTimeout(timer);
    if (stopped) return;
    const now = Date.now();
    let next = Number.POSITIVE_INFINITY;
    for (const check of checks.values()) {
      if (check.busy || check.paused) continue;
      if (check.next <= now && running < AT_ONCE) void run(check);
      else next = Math.min(next, Math.max(check.next, now + 50));
    }
    if (next < Number.POSITIVE_INFINITY) timer = setTimeout(wake, next - now).unref();
  };

  return {
    start() {
      stopped = false;
      wake();
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
    put(wanted: Wanted) {
      const old = checks.get(wanted.id);
      if (old) {
        const before = JSON.stringify([old.name, old.app, old.logo, old.link, old.paused]);
        const resumed = old.paused && !wanted.paused;
        const moved = JSON.stringify(old.targets) !== JSON.stringify(wanted.targets);
        Object.assign(old, wanted);
        if (wanted.paused && old.down) {
          old.down = false;
          incidents.close(old.id, Date.now());
        }
        if (resumed || (moved && !old.chosen))
          Object.assign(old, { next: Date.now() + 2 * SECOND, tries: 0, fails: 0, failing: undefined });
        if (before !== JSON.stringify([old.name, old.app, old.logo, old.link, old.paused]) && old.shown) show(old);
      } else {
        const stored = core.db.get<Stored>('SELECT * FROM checks_targets WHERE id = ?', wanted.id);
        const incident = incidents.current(wanted.id);
        const target = stored && parse(stored.target);
        const now = Date.now();
        checks.set(wanted.id, {
          ...wanted,
          ...(target && { chosen: { target, status: stored!.status } }),
          ...{
            created: stored?.created ?? now,
            next: wanted.sure && !stored ? now : now + Math.random() * Math.min(wanted.every, 30 * SECOND),
            busy: false,
            fails: 0,
            tries: 0,
          },
          ...{ down: incident !== undefined, since: incident?.start ?? stored?.since ?? now, shown: false, asked: [] },
        });
      }
      if (!stopped) wake();
    },
    remove(id: string) {
      const check = checks.get(id);
      if (!check) return;
      checks.delete(id);
      for (const done of check.asked.splice(0)) done();
      incidents.close(id, Date.now());
      if (check.shown) apply(check, []);
    },
    forget(id: string) {
      core.db.run('DELETE FROM checks_targets WHERE id = ?', id);
    },
    ids: () => [...checks.keys()],
    async now(id: string) {
      const check = checks.get(id);
      if (!check || check.paused || stopped) return;
      check.next = 0;
      await new Promise<void>((done) => {
        check.asked.push(done);
        wake();
      });
    },
  };
};
export type Runner = ReturnType<typeof createRunner>;
