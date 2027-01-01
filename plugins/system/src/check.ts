import { type Checked, readCheck } from './answer.ts';
import type { Driver } from './driver.ts';
import { drivers } from './drivers/index.ts';
import { type Reach, runScript } from './reach.ts';
import facts from './script/facts.sh';
import lib from './script/lib.sh';

const list = (driver: Driver) => `
if ${driver.find}; then
  echo "@driver ${driver.id}"
  ${driver.command ? `may ${driver.command.replaceAll('$goal', 'upgrade --with-new-pkgs').replaceAll('$verb', 'update')} || echo "=denied"` : ''}
  ${driver.stamp ? `echo "=touched"; touched ${driver.stamp.split(' ')[0]}` : ''}
  (${driver.list}
  ) 2>&1
fi`;

const stampOf = `
stamp=$(ls -dln ${drivers.flatMap(({ stamp }) => stamp ?? []).join(' ')} 2>/dev/null | sum_of)
if [ -n "$stamp" ] && [ -z "$refresh" ] && [ "$stamp" = "$before" ]; then echo "@same"; exit 0; fi`;

export const checkScript = (refresh: boolean, before = '') => `${lib}
refresh=${refresh ? 1 : ''} before='${before.replaceAll("'", '')}'
${facts}
${stampOf}
${drivers.map(list).join('\n')}
echo "@stamp $(ls -dln ${drivers.flatMap(({ stamp }) => stamp ?? []).join(' ')} 2>/dev/null | sum_of)"
echo "@done"
`;

export async function check(
  lab: Reach,
  id: string,
  refresh: boolean,
  before?: string,
): Promise<Checked | 'same' | undefined> {
  const { out } = await runScript(lab, id, checkScript(refresh, before), { timeout: refresh ? '10m' : '3m' });
  if (!out.includes('@facts')) return undefined;
  return readCheck(out);
}
