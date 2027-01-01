import type { PickPath } from './shared/pick.ts';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export type Value =
  | undefined
  | null
  | boolean
  | number
  | string
  | Uint8Array
  | AsyncIterable<unknown>
  | RawJson
  | Value[]
  | { [key: string]: Value };

export class RawJson {
  readonly text: string;
  readonly pick: PickPath[] | undefined;

  constructor(text: string, pick?: PickPath[]) {
    this.text = text;
    this.pick = pick;
  }
}

export interface Limits {
  memoryMb: number;
  stackKb: number;
  sliceMs: number;
  messageMb: number;
}

export interface HostCall {
  plugin: string;
  box: string;
  call: number;
  scope: Json;
  name: string;
  args: Value[];
  signal: AbortSignal;
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogLine {
  plugin: string;
  box: string;
  level: LogLevel;
  text: string;
}

export interface CallOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
  scope?: Json;
}

export interface Usage {
  memoryBytes: number;
  calls: number;
  busyMs: number;
}

export interface OpenOptions {
  plugin: string;
  code: string;
  sourceMap?: string;
  limits?: Partial<Limits>;
}

export interface Box {
  readonly id: string;
  readonly plugin: string;
  readonly manifest: Json;
  readonly dead: Error | undefined;
  call(path: string[], args: Value[], options?: CallOptions): Promise<Value>;
  usage(): Usage;
  close(): void;
}

export interface BoxesOptions {
  onHostCall(call: HostCall): Promise<Value>;
  onLog(line: LogLine): void;
  onDead?(box: Box, error: Error): void;
}

export interface Boxes {
  open(options: OpenOptions): Promise<Box>;
  close(): Promise<void>;
}
