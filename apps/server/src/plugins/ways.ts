import type { Core } from '../core.ts';
import type { Way } from '../host/index.ts';
import type { Runner } from './runner.ts';

const idle = new Set<Runner['state']>(['off', 'waiting', 'refused']);

export function findWays(core: Core, runners: ReadonlyMap<string, Runner>, app: string | undefined): Way[] {
  const from = new Set((app ? core.items.one('app', app)?.from : undefined)?.map(({ connection }) => connection));
  const open = [...runners.values()].filter(({ state, stored }) => !idle.has(state) && stored.parent === undefined);
  const viaOf = ({ shelved }: Runner) => shelved.plugin.connect?.via;
  const sshBeside = ({ id }: Runner) => {
    const machine = core.items.all('machine').find((one) => one.from.some(({ connection }) => connection === id));
    return open.find((one) => viaOf(one) === 'ssh' && machine?.from.some(({ connection }) => connection === one.id));
  };
  return open.flatMap((runner): Way[] => {
    const via = viaOf(runner);
    if (via !== 'kubernetes' && via !== 'docker') return [];
    const ssh = via === 'docker' ? sshBeside(runner)?.link() : undefined;
    return [{ link: runner.link(), name: runner.shown.name, home: from.has(runner.id), ...(ssh ? { ssh } : {}) }];
  });
}
