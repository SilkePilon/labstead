import { ready } from './basics.ts';
import { inGroups } from './groups.ts';
import { learnFacts, type Machine, onlineNodes } from './memory.ts';
import type { ProxmoxLab } from './options.ts';
import { nodeId } from './places.ts';
import { sshRun, sshWorks } from './ssh.ts';

const command = [
  'for folder in /sys/class/hwmon/hwmon*; do case $(cat "$folder/name") in',
  'coretemp|k10temp|zenpower|cpu_thermal|soc_thermal) cat "$folder"/temp*_input 2>/dev/null | sed "s/^/temp /";; esac;',
  'cat "$folder"/fan*_input 2>/dev/null | sed "s/^/fan /"; done; true',
].join(' ');

export function readSensors(out: string): { temperature?: number; fan?: number } {
  const all = (name: string) =>
    [...out.matchAll(new RegExp(`^${name} (\\d+)$`, 'gm'))]
      .map(([, value]) => Number(value))
      .filter((value) => value > 0);
  const temperatures = all('temp');
  const fans = all('fan');
  return {
    ...(temperatures.length > 0 ? { temperature: Math.max(...temperatures) / 1000 } : {}),
    ...(fans.length > 0 ? { fan: Math.max(...fans) } : {}),
  };
}

export async function collectSensors(lab: ProxmoxLab) {
  await ready(lab);
  if (!(await sshWorks(lab))) return { machine: [] };
  const machine = await inGroups(onlineNodes(), 4, async (node) => {
    const answer = await sshRun(lab, node, command, { timeout: '10s' }).catch(() => undefined);
    const facts = learnFacts(nodeId(node), readSensors(answer?.out ?? ''));
    return { id: nodeId(node), name: node, temperature: facts.temperature, fan: facts.fan };
  });
  return { machine: machine as Machine[] };
}
