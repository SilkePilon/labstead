import type { JSValueHandle } from 'quickjs-wasi';
import type { Argument, Part, Payload } from '../shared/protocol.ts';

export interface Emission {
  op: string;
  args: Argument[];
  payload: Payload | undefined;
  size: number;
}

const SLOTS = 3;

function slot(handle: JSValueHandle | undefined): Argument | undefined {
  if (handle?.isString) return handle.toString();
  if (handle?.isNumber) return handle.toNumber();
  if (handle?.isBool) return handle.toBoolean();
  return undefined;
}

export function readEmission(handles: JSValueHandle[]): Emission {
  const op = slot(handles[0]);
  const args = handles
    .slice(1, 1 + SLOTS)
    .map(slot)
    .filter((argument) => argument !== undefined);
  const json = slot(handles[4]);
  const kinds = slot(handles[5]);
  const emission: Emission = { op: typeof op === 'string' ? op : '', args, payload: undefined, size: 0 };
  if (typeof json !== 'string' || typeof kinds !== 'string') return emission;
  const parts = handles.slice(6).map((handle, index): Part => {
    if (kinds[index] === 's') return { stream: handle.toNumber() };
    const bytes = handle.toUint8Array();
    emission.size += bytes.byteLength;
    return bytes;
  });
  emission.size += json.length;
  emission.payload = { json, parts };
  return emission;
}
