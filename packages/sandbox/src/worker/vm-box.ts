import { createHash } from 'node:crypto';
import { CompileFlags, EvalFlags, JSException, type JSValueHandle, type QuickJS } from 'quickjs-wasi';
import {
  type Argument,
  METER,
  type OpenRequest,
  type Packet,
  type Payload,
  type WireError,
} from '../shared/protocol.ts';
import { type Emission, readEmission } from './emissions.ts';
import type { Engine } from './engine.ts';
import { classify, describeLoad, stackOf, wire } from './failure.ts';
import { fits, kindsOf, partHandle, picked } from './inbound.ts';
import { LogGate } from './logs.ts';
import { digest, quiet, random } from './natives.ts';
import { Quota } from './quota.ts';
import { Slice } from './slice.ts';

const FILE = 'plugin.js';
const LOAD_SLICES = 4;
const JOBS_PER_CHECK = 32;
const MAX_BYTECODE = 200;
const POSTED = new Set(['result', 'host', 'drop', 'pull', 'cancel', 'chunk']);

export interface Surroundings {
  post(packet: Packet): void;
  running(box: number): void;
  idle(): void;
  bytecode: Map<string, Uint8Array>;
}

class Overrun extends Error {}

const errorPayload = (error: WireError): Payload => ({ json: JSON.stringify(error), parts: [] });

export class VmBox {
  #request: OpenRequest;
  #around: Surroundings;
  #vm: QuickJS | undefined;
  #receive!: JSValueHandle;
  #slice = new Slice();
  #quota: Quota;
  #logs = new LogGate();
  #timers = new Map<number, NodeJS.Timeout>();
  #owner = 0;
  #overflow: string | undefined;
  #closed = false;

  constructor(request: OpenRequest, around: Surroundings) {
    this.#request = request;
    this.#around = around;
    this.#quota = new Quota(request.limits.messageBytes);
  }

  async open(engine: Engine): Promise<void> {
    const { memoryBytes, stackBytes } = this.#request.limits;
    const { vm, receive } = await engine.clone({ memoryBytes, stackBytes, interrupt: () => this.#slice.over() });
    if (this.#closed) {
      vm.dispose();
      return;
    }
    this.#vm = vm;
    this.#receive = receive;
    this.#registerNatives(vm);
    try {
      const manifest = await this.#load(vm);
      this.#post('opened', [], { json: manifest, parts: [] });
    } catch (error) {
      this.#post('failed', [], errorPayload(describeLoad(error, this.#slice.tripped)));
      this.close();
    }
  }

  deliver(op: string, args: Argument[], payload?: Payload): void {
    const vm = this.#vm;
    if (!vm) return;
    if (op === 'answer') this.#quota.settle(args[0] as number);
    const [sentArgs, sentPayload] = payload ? this.#admit(vm, op, args, payload) : [args, undefined];
    try {
      this.#run(this.#request.limits.sliceMs, () => this.#send(vm, op, sentArgs, sentPayload));
    } catch (error) {
      if (this.#slice.tripped) this.#stopOwner(vm, stackOf(error));
      else this.#die(classify(error));
    }
    if (this.#overflow !== undefined) {
      this.#die(wire('BOX_STACK', 'The plugin called itself too deeply', this.#overflow));
    }
  }

  close(): void {
    const vm = this.#vm;
    this.#closed = true;
    this.#vm = undefined;
    for (const timer of this.#timers.values()) clearTimeout(timer);
    this.#timers.clear();
    vm?.dispose();
  }

  async #load(vm: QuickJS): Promise<string> {
    const limit = this.#request.limits.sliceMs * LOAD_SLICES;
    const loading = this.#run(limit, (keep) => {
      this.#send(vm, 'start', [this.#request.mark]);
      return keep(this.#evaluate(vm));
    });
    if (loading.promiseState === 0) {
      return this.#run(limit, () => {
        throw new JSException(vm.newError(new TypeError('A plugin cannot wait for something while it loads')));
      });
    }
    const loaded = await vm.resolvePromise(loading);
    return this.#run(limit, () => {
      if ('error' in loaded) throw new JSException(loaded.error);
      return vm.callFunction(this.#receive, vm.undefined, vm.newString('load'), loaded.value).toString();
    });
  }

  #evaluate(vm: QuickJS): JSValueHandle {
    const { code } = this.#request;
    const { bytecode } = this.#around;
    const key = createHash('sha256').update(code).digest('base64');
    const known = bytecode.get(key);
    if (known) return vm.evalBytecode(known);
    let compiled: Uint8Array;
    try {
      compiled = vm.compile(code, FILE, EvalFlags.TYPE_MODULE, CompileFlags.STRIP_SOURCE);
    } catch {
      return vm.evalCode(code, FILE, EvalFlags.TYPE_MODULE);
    }
    if (bytecode.size >= MAX_BYTECODE) bytecode.clear();
    bytecode.set(key, compiled);
    return vm.evalBytecode(compiled);
  }

  #run<T>(limitMs: number, action: (keep: (handle: JSValueHandle) => JSValueHandle) => T): T {
    const vm = this.#vm as QuickJS;
    this.#owner = 0;
    this.#quota.beginRun();
    this.#slice.begin(limitMs);
    this.#around.running(this.#request.box);
    const startedAt = performance.now();
    try {
      return vm.withScope((scope) => {
        const result = action((handle) => scope.escape(handle));
        while (vm.hasPendingJob()) {
          vm.executePendingJobs(JOBS_PER_CHECK);
          if (this.#slice.over()) throw new Overrun();
        }
        return result;
      });
    } finally {
      this.#around.idle();
      this.#request.meter[METER.busy]! += performance.now() - startedAt;
      this.#measure(vm);
    }
  }

  #measure(vm: QuickJS): void {
    try {
      this.#request.meter[METER.memory] = vm.getLinearMemorySize();
    } catch {}
  }

  #stopOwner(vm: QuickJS, stack: string | undefined): void {
    const owner = this.#owner;
    const reason = wire('BOX_SLICE', `The plugin kept busy for more than ${this.#request.limits.sliceMs} ms`, stack);
    if (owner > 0) this.#post('stopped', [owner], errorPayload(reason));
    try {
      this.#run(this.#request.limits.sliceMs, () => this.#send(vm, 'end', [owner], errorPayload(reason)));
    } catch (error) {
      this.#die(
        this.#slice.tripped
          ? wire('BOX_RUNAWAY', 'The plugin does not stop', stackOf(error) ?? stack)
          : classify(error),
      );
    }
  }

  #die(reason: WireError): void {
    if (!this.#vm) return;
    this.#post('dead', [], errorPayload(reason));
    this.close();
  }

  #admit(vm: QuickJS, op: string, args: Argument[], payload: Payload): [Argument[], Payload] {
    let problem: string;
    try {
      const ready = picked(payload);
      if (fits(ready, this.#request.limits.memoryBytes - vm.getAllocatedSize())) return [args, ready];
      problem = 'The answer is larger than the free memory of the box';
    } catch {
      problem = 'The answer is not valid JSON';
    }
    const failure = errorPayload({ ...wire('BOX_LIMIT', problem), name: 'LimitError' });
    if (op === 'answer') return [[args[0]!, false], failure];
    if (op === 'chunk') return [[args[0]!, 'failed'], failure];
    return [args, payload];
  }

  #send(vm: QuickJS, op: string, args: Argument[], payload?: Payload): void {
    const handles = [vm.newString(op), vm.hostToHandle(args[0]), vm.hostToHandle(args[1])];
    if (payload) {
      handles.push(vm.newString(payload.json), vm.newString(kindsOf(payload.parts)));
      for (const part of payload.parts) handles.push(partHandle(vm, part));
    }
    vm.callFunction(this.#receive, vm.undefined, ...handles);
  }

  #registerNatives(vm: QuickJS): void {
    const natives = {
      random: random(vm),
      digest: digest(vm),
      owner: (call: JSValueHandle) => {
        this.#owner = call.isNumber ? call.toNumber() : 0;
        return vm.undefined;
      },
      emit: (...handles: JSValueHandle[]) => {
        const refusal = this.#emitted(readEmission(handles));
        return refusal ? vm.newString(refusal) : vm.undefined;
      },
    };
    for (const [name, native] of Object.entries(natives)) vm.registerHostCallback(name, quiet(native));
  }

  #emitted({ op, args, payload, size }: Emission): string {
    const [first] = args;
    if (op === 'log') return this.#log(args);
    if (op === 'overflow') {
      this.#overflow = `${first ?? ''}`;
      return '';
    }
    if (typeof first !== 'number') return 'The message is not complete';
    if (op === 'timer') return this.#startTimer(first, Number(args[2]));
    if (op === 'untimer') return this.#stopTimer(first);
    if (!POSTED.has(op)) return 'Unknown message';
    const refusal = this.#quota.post(size) || (op === 'host' ? this.#quota.ask(first, size) : '');
    if (refusal) return refusal;
    if (op === 'drop') this.#quota.settle(first);
    this.#post(op, args, payload);
    return '';
  }

  #log(args: Argument[]): string {
    const { open, dropped } = this.#logs.admit();
    if (dropped > 0) this.#post('log', ['warn', `${dropped} lines left out`]);
    if (open) this.#post('log', args);
    return '';
  }

  #startTimer(id: number, ms: number): string {
    const refusal = this.#quota.timer(this.#timers.size);
    if (refusal || this.#timers.has(id)) return refusal || 'The timer already runs';
    const fire = () => {
      this.#timers.delete(id);
      this.deliver('timer', [id]);
    };
    this.#timers.set(id, setTimeout(fire, ms));
    return '';
  }

  #stopTimer(id: number): string {
    clearTimeout(this.#timers.get(id));
    this.#timers.delete(id);
    return '';
  }

  #post(op: string, args: Argument[], payload?: Payload): void {
    this.#around.post({ box: this.#request.box, op, args, ...(payload ? { payload } : {}) });
  }
}
