import type { QuickJS } from 'quickjs-wasi';
import { pickJson } from '../shared/pick.ts';
import type { Part, Payload } from '../shared/protocol.ts';

const ROOM = 2;

const weigh = (part: Part) => {
  if (part instanceof Uint8Array) return part.byteLength;
  return 'json' in part ? part.json.length : 0;
};

export function picked(payload: Payload): Payload {
  const parts = payload.parts.map((part) =>
    !(part instanceof Uint8Array) && 'json' in part && part.pick ? { json: pickJson(part.json, part.pick) } : part,
  );
  return { json: payload.json, parts };
}

export function fits(payload: Payload, freeBytes: number): boolean {
  const size = payload.parts.reduce((sum, part) => sum + weigh(part), payload.json.length);
  return size * ROOM <= freeBytes;
}

export const kindsOf = (parts: Part[]) =>
  parts.map((part) => (part instanceof Uint8Array ? 'b' : 'stream' in part ? 's' : 'j')).join('');

export function partHandle(vm: QuickJS, part: Part) {
  if (part instanceof Uint8Array) return vm.newUint8Array(part);
  return 'stream' in part ? vm.newNumber(part.stream) : vm.newString(part.json);
}
