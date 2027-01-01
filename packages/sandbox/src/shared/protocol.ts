import type { PickPath } from './pick.ts';

export type Part = Uint8Array | { stream: number } | { json: string; pick?: PickPath[] };

export interface Payload {
  json: string;
  parts: Part[];
}

export type Argument = string | number | boolean;

export interface Packet {
  box: number;
  op: string;
  args: Argument[];
  payload?: Payload;
}

export interface WireError {
  name: string;
  message: string;
  stack?: string;
  code?: string;
  details?: unknown;
}

export interface BoxLimits {
  memoryBytes: number;
  stackBytes: number;
  sliceMs: number;
  messageBytes: number;
}

export interface OpenRequest {
  box: number;
  code: string;
  mark: string;
  limits: BoxLimits;
  meter: Float64Array<SharedArrayBuffer>;
}

export type ToWorker = { type: 'open'; request: OpenRequest } | { type: 'close'; box: number } | Packet;

export const METER = { memory: 0, busy: 1, size: 2 } as const;
export const CLOCK = { startedAt: 0, box: 1, size: 2 } as const;

export const now = () => performance.timeOrigin + performance.now();
