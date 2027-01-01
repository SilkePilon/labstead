import { readPorts } from '../apps/addresses.ts';
import type { Unit } from '../apps/unit.ts';
import { said } from '../engine/errors.ts';
import type { AnyLab } from '../engine/types.ts';

const places = [/Bind for \S*:(\d+) failed/i, /:(\d+): bind/i, /port :?(\d+)/i];
export const readPort = (text: string) => Number(places.map((place) => place.exec(text)?.[1]).find(Boolean) ?? 0);

export async function whoUsesPort(
  _lab: AnyLab,
  error: unknown,
  unit: Unit,
  others: Unit[],
): Promise<string | undefined> {
  const text = said(error);
  if (!/port is already allocated|address already in use/i.test(text)) return undefined;
  const port = readPort(text);
  if (!port) return undefined;
  const owner = others.find(
    (other) =>
      other !== unit && other.seen.State === 'running' && readPorts(other).some(({ outside }) => outside === port),
  );
  return `${unit.name} cannot start, because port ${port} is already used by ${owner ? owner.name : 'another program on the machine'}`;
}
