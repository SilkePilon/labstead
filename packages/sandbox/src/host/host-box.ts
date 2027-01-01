import { randomUUID } from 'node:crypto';
import { BoxError, type BoxErrorCode, PluginError } from '../errors.ts';
import {
  type Argument,
  type BoxLimits,
  METER,
  type OpenRequest,
  type Packet,
  type Payload,
  type WireError,
} from '../shared/protocol.ts';
import { Reader } from '../shared/reader.ts';
import { Source, type StreamState } from '../shared/source.ts';
import type { Box, BoxesOptions, CallOptions, Json, LogLevel, OpenOptions, Usage, Value } from '../types.ts';
import { ActiveCall } from './call.ts';
import { decodeValue, encodeValue, parseUntrusted, readWire, toWire } from './payloads.ts';
import { StackReader } from './stack.ts';

const DEFAULT_TIMEOUT_MS = 30_000;
const LEVELS = new Set<string>(['debug', 'info', 'warn', 'error']);
const STATES = new Set<string>(['more', 'done', 'failed']);

export interface HostBoxLink {
  send(packet: Packet): void;
  open(request: OpenRequest): void;
  forget(box: number): void;
}

const isBoxCode = (code: string | undefined): code is BoxErrorCode => code?.startsWith('BOX_') ?? false;

export class HostBox implements Box {
  readonly id: string;
  readonly plugin: string;
  readonly number: number;
  manifest: Json = null;
  dead: BoxError | undefined;
  #options: BoxesOptions;
  #link: HostBoxLink;
  #request: OpenRequest;
  #stacks: StackReader;
  #meter = new Float64Array(new SharedArrayBuffer(METER.size * Float64Array.BYTES_PER_ELEMENT));
  #calls = new Map<number, ActiveCall>();
  #sources = new Map<number, ActiveCall>();
  #readers = new Map<number, ActiveCall>();
  #lastCall = 0;
  #lastSource = 0;
  #opening = Promise.withResolvers<void>();
  #opened = false;

  constructor(number: number, open: OpenOptions, limits: BoxLimits, options: BoxesOptions, link: HostBoxLink) {
    this.number = number;
    this.plugin = open.plugin;
    this.id = `${open.plugin}#${number}`;
    this.#options = options;
    this.#link = link;
    this.#stacks = new StackReader(open.sourceMap);
    this.#request = { box: number, code: open.code, mark: randomUUID(), limits, meter: this.#meter };
    this.#opening.promise.catch(() => {});
  }

  get sliceMs(): number {
    return this.#request.limits.sliceMs;
  }

  start(): Promise<void> {
    this.#link.open(this.#request);
    return this.#opening.promise;
  }

  restart(): void {
    this.#endAll(new BoxError('BOX_RESTARTED', 'Another plugin got stuck, so this box started again'));
    if (this.#opened) {
      this.#opened = false;
      this.#opening = Promise.withResolvers();
      this.#opening.promise.catch(() => {});
    }
    this.#link.open(this.#request);
  }

  async call(path: string[], args: Value[], options: CallOptions = {}): Promise<Value> {
    options.signal?.throwIfAborted();
    if (this.dead) throw this.dead;
    const call = new ActiveCall(++this.#lastCall, options.scope ?? null);
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.#calls.set(call.id, call);
    call.limit(
      timeoutMs,
      () => this.#end(call, new BoxError('BOX_TIMEOUT', `The call took longer than ${timeoutMs} ms`), true),
      options.signal,
      () =>
        this.#end(call, new BoxError('BOX_ABORTED', 'The call was aborted', { cause: options.signal?.reason }), true),
    );
    void this.#begin(call, path, args);
    return call.result;
  }

  usage(): Usage {
    return {
      memoryBytes: this.#meter[METER.memory]!,
      calls: this.#lastCall,
      busyMs: this.#meter[METER.busy]!,
    };
  }

  close(): void {
    this.die(new BoxError('BOX_CLOSED', 'The box is closed'), false);
  }

  die(error: BoxError, report = true): void {
    if (this.dead) return;
    this.dead = error;
    this.#opening.reject(error);
    this.#endAll(error);
    this.#link.forget(this.number);
    if (report && this.#opened) this.#options.onDead?.(this, error);
  }

  receive({ op, args, payload }: Packet): void {
    if (this.dead) return;
    try {
      this.#receive(op, args, payload);
    } catch (error) {
      this.die(new BoxError('BOX_BROKEN', 'The box sent a message that makes no sense', { cause: error }));
    }
  }

  #receive(op: string, args: Argument[], payload: Payload | undefined): void {
    const id = Number(args[0]);
    switch (op) {
      case 'opened':
        this.manifest = parseUntrusted(payload!.json) as Json;
        this.#opened = true;
        this.#opening.resolve();
        break;
      case 'failed':
      case 'dead':
        this.die(this.#boxError(readWire(payload)));
        break;
      case 'log':
        this.#log(`${args[0]}`, `${args[1]}`);
        break;
      case 'stopped':
        this.#endBy(id, this.#boxError(readWire(payload)));
        break;
      case 'result':
        this.#result(id, args[1] === 'ok', payload!);
        break;
      case 'host':
        void this.#ask(id, Number(args[1]), `${args[2]}`, payload!);
        break;
      case 'drop':
        for (const call of this.#calls.values()) call.hosts.get(id)?.abort();
        break;
      case 'pull':
        this.#sources.get(id)?.sources.get(id)?.pull();
        break;
      case 'cancel':
        this.#closeSource(id, true);
        break;
      case 'chunk':
        this.#chunk(id, `${args[1]}`, payload!);
        break;
    }
  }

  async #begin(call: ActiveCall, path: string[], args: Value[]): Promise<void> {
    try {
      await this.#opening.promise;
      if (!this.#calls.has(call.id)) return;
      this.#send('call', [call.id, JSON.stringify(path)], this.#encode(call, args));
    } catch (error) {
      this.#end(call, error as Error, false);
    }
  }

  async #ask(id: number, callId: number, name: string, payload: Payload): Promise<void> {
    const call = this.#calls.get(callId);
    if (!call || call.hosts.has(id)) return;
    const controller = new AbortController();
    call.hosts.set(id, controller);
    const answer = (ok: boolean, value: unknown) => {
      if (call.hosts.get(id) !== controller) return;
      const encoded = this.#encode(call, value);
      call.hosts.delete(id);
      this.#send('answer', [id, ok], encoded);
    };
    try {
      const args = this.#decode(call, payload) as Value[];
      const { scope } = call;
      const request = { plugin: this.plugin, box: this.id, call: callId, scope, name, args, signal: controller.signal };
      answer(true, await this.#options.onHostCall(request));
    } catch (error) {
      answer(false, toWire(error));
    }
  }

  #result(id: number, ok: boolean, payload: Payload): void {
    const call = this.#calls.get(id);
    if (!call || call.returned) return;
    call.returned = true;
    call.stopTimer();
    if (ok) call.resolve(this.#decode(call, payload) as Value);
    else call.reject(this.#pluginError(readWire(payload)));
    this.#settle(call);
  }

  #chunk(id: number, state: string, payload: Payload): void {
    const call = this.#readers.get(id);
    const reader = call?.readers.get(id);
    if (!call || !reader || !STATES.has(state)) return;
    const content = state === 'failed' ? this.#pluginError(readWire(payload)) : this.#decode(call, payload);
    if (state === 'more' && !Array.isArray(content)) throw new TypeError('Chunks come as a list');
    reader.receive(state as StreamState, content);
  }

  #encode(call: ActiveCall, value: unknown): Payload {
    return encodeValue(value, this.#request.mark, (iterable) => this.#publish(call, iterable));
  }

  #decode(call: ActiveCall, payload: Payload): unknown {
    return decodeValue(payload, this.#request.mark, (stream) => this.#read(call, stream));
  }

  #publish(call: ActiveCall, iterable: AsyncIterable<unknown>): number {
    const id = ++this.#lastSource;
    const deliver = (state: StreamState, content: unknown) => {
      try {
        this.#send('chunk', [id, state], this.#encode(call, state === 'failed' ? toWire(content) : content));
      } catch (error) {
        source.cancel();
        this.#send('chunk', [id, 'failed'], this.#encode(call, toWire(error)));
        this.#closeSource(id, false);
        return;
      }
      if (state !== 'more') this.#closeSource(id, false);
    };
    const source = new Source(iterable, deliver, setImmediate);
    call.sources.set(id, source);
    this.#sources.set(id, call);
    return id;
  }

  #closeSource(id: number, cancel: boolean): void {
    const call = this.#sources.get(id);
    if (cancel) call?.sources.get(id)?.cancel();
    call?.sources.delete(id);
    this.#sources.delete(id);
  }

  #read(call: ActiveCall, id: number): Reader {
    if (this.#readers.has(id)) throw new TypeError('The stream is already in use');
    const reader = new Reader({
      pull: () => this.#send('pull', [id]),
      cancel: () => this.#send('cancel', [id]),
      closed: () => {
        call.readers.delete(id);
        this.#readers.delete(id);
        this.#settle(call);
      },
    });
    call.readers.set(id, reader);
    this.#readers.set(id, call);
    return reader;
  }

  #settle(call: ActiveCall): void {
    if (call.returned && call.readers.size === 0)
      this.#end(call, new BoxError('BOX_CLOSED', 'The call has ended'), false);
  }

  #endBy(id: number, reason: Error): void {
    const call = this.#calls.get(id);
    if (call) this.#end(call, reason, false);
  }

  #end(call: ActiveCall, reason: Error, tell: boolean): void {
    if (!this.#calls.delete(call.id)) return;
    for (const id of call.sources.keys()) this.#sources.delete(id);
    if (tell && this.#opened) {
      this.#send('end', [call.id], { json: JSON.stringify(toWire(reason)), parts: [] });
    }
    call.release(reason);
    call.reject(reason);
  }

  #endAll(reason: Error): void {
    for (const call of [...this.#calls.values()]) this.#end(call, reason, false);
  }

  #log(level: string, text: string): void {
    const known = LEVELS.has(level) ? (level as LogLevel) : 'info';
    this.#options.onLog({ plugin: this.plugin, box: this.id, level: known, text });
  }

  #send(op: string, args: Argument[], payload?: Payload): void {
    if (!this.dead) this.#link.send({ box: this.number, op, args, ...(payload ? { payload } : {}) });
  }

  #boxError(wire: WireError): BoxError {
    const error = new BoxError(isBoxCode(wire.code) ? wire.code : 'BOX_BROKEN', wire.message);
    if (wire.code === 'BOX_LOAD') error.message = `${wire.name}: ${wire.message}`;
    error.stack = this.#stacks.read(error.name, error.message, wire.stack);
    return error;
  }

  #pluginError(wire: WireError): PluginError {
    const error = new PluginError(wire.name, wire.message, wire.code, wire.details);
    error.stack = this.#stacks.read(wire.name, wire.message, wire.stack);
    return error;
  }
}
