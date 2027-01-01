import type { Platform } from '@labstead/protocol';
import type { Lack, PlatformInfo } from '@labstead/sdk';

const usual: Record<Lack, string> = {
  missing: 'Not found here',
  denied: 'There is no permission to use {socket}',
  closed: '{socket} does not answer',
  rootless: 'It runs without root and uses another socket',
  selinux: 'SELinux blocks {socket}',
  userns: 'User namespaces block {socket}',
  role: 'The role does not allow enough: {fault}',
  address: 'Needs an address',
};
export interface HelpFacts {
  socket?: string;
  group?: number;
  user?: number;
  fault?: string;
}

export function helpFor(
  reason: Lack,
  info: PlatformInfo | undefined,
  facts: HelpFacts,
): NonNullable<Platform['missing']> {
  const fill = (text: string) =>
    text.replace(/\{(socket|group|user|fault)\}/g, (all, name: keyof HelpFacts) => String(facts[name] ?? all));
  const { text, steps = [] } = info?.help[reason] ?? { text: usual[reason] };
  return {
    reason,
    text: fill(text),
    steps: steps.map((step) => ({ text: fill(step.text), ...(step.copy ? { copy: fill(step.copy) } : {}) })),
  };
}
