import { posix } from 'node:path';
import type { Json, RunChunk } from '@labstead/sdk';
import type { Actor, Core } from '../core.ts';
import { Problem } from '../problem.ts';

export interface Checkout {
  machine: string;
  folder: string;
  branch: string;
  remote?: string;
}
export interface Checkouts {
  of(machine: string | undefined, file: string | undefined, actor: Actor): Promise<Checkout | null>;
  update(checkout: Checkout, actor: Actor): Promise<void>;
  record(checkout: Checkout, files: string[], message: string, actor: Actor): Promise<boolean>;
}

const KNOWN_MS = 10 * 60_000;
const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;
const prelude = (folder: string) => `
command -v git >/dev/null 2>&1 || exit 20
cd ${quote(folder)} 2>/dev/null || exit 21
owner=$(stat -c %u .); group=$(stat -c %g .)
run() { "$@"; }
if [ "$(id -u)" = 0 ] && [ "$owner" != 0 ] && setpriv --reuid "$owner" --regid "$group" --clear-groups true 2>/dev/null; then
  home=$(getent passwd "$owner" 2>/dev/null | cut -d: -f6)
  run() { HOME="\${home:-/}" setpriv --reuid "$owner" --regid "$group" --clear-groups "$@"; }
fi
export GIT_TERMINAL_PROMPT=0
g() { run git -c safe.directory='*' -c core.hooksPath=/dev/null -c core.fsmonitor=false "$@"; }
keep() { [ "$(id -u)" = 0 ] && chown -R "$owner:$group" .git 2>/dev/null; }
`;

const look = (file: string) => `${prelude(posix.dirname(file))}
top=$(g rev-parse --show-toplevel 2>/dev/null) || exit 22
g ls-files --error-unmatch ${quote(posix.basename(file))} >/dev/null 2>&1 || exit 23
branch=$(g symbolic-ref --short HEAD 2>/dev/null) || exit 24
remote=$(g config --get "branch.$branch.remote" || echo origin)
printf '%s\\n%s\\n%s\\n' "$top" "$branch" "$(g config --get "remote.$remote.url")"`;

export const createCheckouts = (core: Core): Checkouts => {
  const known = new Map<string, { until: number; checkout: Promise<Checkout | null> }>();

  const run = async (machine: string, command: string, actor: Actor, timeout = '60s') => {
    const source = core.plugins.able('machine', machine, 'run');
    if (!source) return null;
    const item = core.items.view('machine', machine, source.connection) ?? core.items.one('machine', machine);
    const args = { item, command, options: { root: true, timeout } } as unknown as Json;
    let [out, err, code] = ['', '', 1];
    for await (const chunk of core.plugins.stream<RunChunk>(source.connection, ['runner', 'run'], args, actor)) {
      if ('out' in chunk) out += chunk.out;
      else if ('err' in chunk) err += chunk.err;
      else code = chunk.code;
    }
    return { code, out, err };
  };
  const search = async (machine: string, file: string, actor: Actor): Promise<Checkout | null> => {
    const answer = await run(machine, look(file), actor, '20s').catch(() => null);
    if (answer?.code !== 0) return null;
    const [folder, branch, remote] = answer.out.trim().split('\n');
    return folder && branch ? { machine, folder, branch, ...(remote ? { remote } : {}) } : null;
  };

  return {
    of(machine, file, actor) {
      if (!machine || !file?.startsWith('/')) return Promise.resolve(null);
      const key = `${machine}\0${posix.dirname(file)}`;
      const before = known.get(key);
      if (before && before.until > Date.now()) return before.checkout;
      const checkout = search(machine, file, { me: actor.me, signal: actor.signal });
      known.set(key, { until: Date.now() + KNOWN_MS, checkout });
      return checkout;
    },
    async update({ machine, folder, branch }, actor) {
      const command = `${prelude(folder)}
remote=$(g config --get ${quote(`branch.${branch}.remote`)} || echo origin)
g pull --ff-only --quiet "$remote" ${quote(branch)}; code=$?; keep; exit $code`;
      const answer = await run(machine, command, actor, '3m');
      if (answer?.code === 0) return;
      const reason = answer?.err.trim().split('\n').at(-1);
      throw new Problem(409, 'pull', `git pull failed in ${folder}${reason ? `: ${reason}` : ''}`);
    },
    async record({ machine, folder, remote }, files, message, actor) {
      const paths = files.map((file) => quote(posix.relative(folder, file))).join(' ');
      const who = `-c user.name=${quote(actor.me.name)} -c user.email=labstead@localhost`;
      const command = `${prelude(folder)}
g add -- ${paths} || { keep; exit 30; }
g diff --cached --quiet -- ${paths} || g ${who} commit --quiet --message ${quote(message)} --only -- ${paths}; code=$?
${remote ? 'timeout 30 true 2>/dev/null && g push --quiet >/dev/null 2>&1' : ''}
keep; exit $code`;
      return (await run(machine, command, actor))?.code === 0;
    },
  };
};
