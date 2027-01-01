import type { Grade, UpdateNeed } from '@labstead/protocol';
import type { Reported } from '../types.ts';
import type { Check, Finding } from './types.ts';
import { plural } from './words.ts';

const icons: [words: RegExp, icon: string][] = [
  [/reboot/i, 'reboot'],
  [/security/i, 'shield'],
  [/database|volume/i, 'database'],
  [/roll ?back/i, 'undo'],
  [/compatib/i, 'cpu'],
  [/capacity|machine|affected/i, 'server'],
  [/configuration|extension|setting/i, 'sliders'],
  [/breaking/i, 'alert'],
  [/issue/i, 'bug'],
  [/download|size/i, 'download'],
  [/kernel|package|image/i, 'package'],
  [/session|terminal/i, 'terminal'],
  [/stream/i, 'play'],
];
const words: Record<UpdateNeed, [verdict: string, result: Grade]> = {
  outage: ['Caused an outage', 'stop'],
  build: ['No compatible build', 'stop'],
  git: ['Git is not connected', 'look'],
  retired: ['Image no longer maintained', 'stop'],
  breaking: ['Breaking changes', 'look'],
  rights: ['Permission changes', 'look'],
  sessions: ['Interrupts sessions', 'ok'],
  config: ['Configuration changes', 'look'],
  files: ['File changes required', 'look'],
  data: ['Data migration required', 'look'],
  oneway: ['No rollback', 'look'],
  reboot: ['Reboot required', 'look'],
  security: ['Security fix', 'ok'],
  restart: ['App restart', 'ok'],
};

const fromRows = ({ checks = [], needs = [], problem }: Reported): Finding[] => {
  const rows = checks.map(
    ({ name, value, note, result = 'ok' }): Finding => ({
      icon: icons.find(([test]) => test.test(name))?.[1] ?? 'check',
      name,
      value,
      ...(note && { note }),
      result,
      ...(result !== 'ok' && { verdict: `${name}: ${value}` }),
    }),
  );
  const asked = needs.map((need): Finding => {
    const [verdict, result] = words[need];
    return { needs: [need], result, ...(result !== 'ok' && { verdict }) };
  });
  return [...(problem ? [{ result: 'stop' as const, verdict: problem }] : []), ...asked, ...rows];
};

export const fromPlugin: Check = {
  id: 'plugin',
  weight: 45,
  run({ reported }, { plugin }) {
    const source = reported ?? plugin;
    if (!source) return undefined;
    const found = fromRows(source);
    if (reported?.cannot?.includes('updates'))
      found.push({
        icon: 'lock',
        name: 'Install',
        value: 'Not offered here',
        note: 'Has to be done on the machine',
        result: 'look',
        verdict: 'Cannot be installed from here',
      });
    const has = (word: RegExp) => source.checks?.some(({ name }) => word.test(name));
    if (reported && source.needs?.includes('reboot') && !has(/reboot/i))
      found.push({
        icon: 'reboot',
        name: 'Reboot',
        value: 'Required',
        ...(source.machines?.length && { note: plural(source.machines.length, 'machine') }),
        result: 'look',
      });
    else if (reported?.type === 'packages' && !has(/reboot/i))
      found.push({ icon: 'reboot', name: 'Reboot', value: 'Not required' });
    if (reported?.packages?.length && !has(/package/i))
      found.push({ icon: 'package', name: 'Packages', value: plural(reported.packages.length, 'package') });
    return found;
  },
};
