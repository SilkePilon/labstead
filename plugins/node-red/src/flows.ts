import type { Draft, issue, workflow } from '@labstead/sdk';
import { type Comms, isTrouble } from './comms.ts';

export interface Node {
  id: string;
  type: string;
  z?: string;
  label?: string;
  name?: string;
  info?: string;
  disabled?: boolean;
  d?: boolean;
}

const LONGEST = 80;

const wordsOf = (text: string) => {
  const key = text.startsWith('node-red:') ? text.split('.').at(-1)!.replace(/[-_]/g, ' ') : text;
  return key.length > LONGEST ? `${key.slice(0, LONGEST - 1)}…` : key;
};
const firstLine = (info: string | undefined) => {
  const line = info
    ?.split('\n')[0]
    ?.replace(/^#+\s*/, '')
    .trim();
  return line ? line.slice(0, LONGEST) : undefined;
};

export function flowItems(nodes: Node[], { statuses, state }: Pick<Comms, 'statuses' | 'state'>, page: string) {
  const inFlow = Map.groupBy(
    nodes.filter(({ z }) => z),
    ({ z }) => z!,
  );
  const workflows = nodes
    .filter(({ type }) => type === 'tab')
    .map(({ id, label, disabled, info }): Draft<typeof workflow> => {
      const broken = disabled
        ? undefined
        : (inFlow.get(id) ?? []).find((node) => !node.d && isTrouble(statuses.get(node.id) ?? {}));
      const status = broken && statuses.get(broken.id);
      return {
        id,
        name: label || 'Flow',
        link: `${page}/#flow/${id}`,
        state: broken ? 'failed' : 'scheduled',
        enabled: !disabled,
        about: firstLine(info),
        problem: broken && `${broken.name || broken.type}: ${wordsOf(status!.text!)}`,
        cannot: ['run', 'stop', disabled ? 'disable' : 'enable'],
      };
    });
  return { workflow: workflows, issue: stopped(state, page) };
}

let since: { error: string; at: number } | undefined;
function stopped({ error, types = [], modules = [] }: Comms['state'], link: string): Draft<typeof issue>[] {
  const reasons: Record<string, string> = {
    'missing-types': `These nodes are not installed: ${[...new Set(types)].join(', ')}`,
    'missing-modules': `These modules are missing: ${modules.map(({ module }) => module).join(', ')}`,
    'safe-mode': 'Node-RED was started in safe mode',
  };
  const why = reasons[error ?? ''];
  if (!error || !why) {
    since = undefined;
    return [];
  }
  if (since?.error !== error) since = { error, at: Date.now() };
  return [{ id: 'stopped', name: 'Flows are stopped', level: 'bad', why, since: since.at, link }];
}
