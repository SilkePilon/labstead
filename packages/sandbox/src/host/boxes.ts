import { Worker } from 'node:worker_threads';
import { BoxError } from '../errors.ts';
import { CLOCK, now, type Packet, type ToWorker } from '../shared/protocol.ts';
import type { Box, Boxes, BoxesOptions, OpenOptions } from '../types.ts';
import { HostBox, type HostBoxLink } from './host-box.ts';
import { readLimits } from './limits.ts';

const WATCH_EVERY_MS = 500;
const STUCK_MS = 2000;
const STUCK_SLICES = 8;
const MAX_CODE = 5 * 2 ** 20;
const WORKER = new URL(`../worker/main${import.meta.url.endsWith('.ts') ? '.ts' : '.js'}`, import.meta.url);

interface Running {
  worker: Worker;
  clock: Float64Array;
  ready: boolean;
  queue: ToWorker[];
}

class WorkerBoxes implements Boxes {
  #options: BoxesOptions;
  #boxes = new Map<number, HostBox>();
  #running: Running | undefined;
  #last = 0;
  #suspect = 0;
  #watch: NodeJS.Timeout | undefined;
  #closed = false;
  #link: HostBoxLink = {
    send: (packet) => this.#send(packet),
    open: (request) => this.#send({ type: 'open', request }),
    forget: (box) => {
      if (this.#boxes.delete(box) && this.#running) this.#send({ type: 'close', box });
    },
  };

  constructor(options: BoxesOptions) {
    this.#options = options;
  }

  async open(options: OpenOptions): Promise<Box> {
    if (this.#closed) throw new BoxError('BOX_CLOSED', 'The boxes are closed');
    if (options.code.length > MAX_CODE) throw new BoxError('BOX_LOAD', 'The plugin is larger than 5 MB');
    const box = new HostBox(++this.#last, options, readLimits(options.limits), this.#options, this.#link);
    this.#boxes.set(box.number, box);
    await box.start();
    return box;
  }

  async close(): Promise<void> {
    this.#closed = true;
    for (const box of [...this.#boxes.values()]) box.close();
    clearInterval(this.#watch);
    const running = this.#running;
    this.#running = undefined;
    await running?.worker.terminate();
  }

  #send(message: ToWorker): void {
    const running = (this.#running ??= this.#start());
    if (running.ready) running.worker.postMessage(message);
    else running.queue.push(message);
  }

  #start(): Running {
    const clock = new Float64Array(new SharedArrayBuffer(CLOCK.size * Float64Array.BYTES_PER_ELEMENT));
    const worker = new Worker(WORKER, {
      workerData: clock,
      env: {},
      execArgv: ['--disable-warning=ExperimentalWarning'],
      resourceLimits: { maxOldGenerationSizeMb: 256 },
    });
    const running: Running = { worker, clock, ready: false, queue: [] };
    worker.on('message', (packet: Packet) => this.#receive(running, packet));
    worker.on('error', (error) => this.#lost(running, error));
    worker.on('exit', () => this.#lost(running, undefined));
    clearInterval(this.#watch);
    this.#watch = setInterval(() => this.#look(running), WATCH_EVERY_MS);
    this.#watch.unref();
    return running;
  }

  #receive(running: Running, packet: Packet): void {
    if (running !== this.#running) return;
    if (packet.op !== 'ready') {
      this.#boxes.get(packet.box)?.receive(packet);
      return;
    }
    running.ready = true;
    for (const message of running.queue.splice(0)) running.worker.postMessage(message);
  }

  #look(running: Running): void {
    const startedAt = running.clock[CLOCK.startedAt]!;
    const box = this.#boxes.get(running.clock[CLOCK.box]!);
    const patience = Math.max(STUCK_MS, (box?.sliceMs ?? 0) * STUCK_SLICES);
    const stuck = startedAt > 0 && now() - startedAt > patience;
    if (stuck && this.#suspect === startedAt) this.#lost(running, undefined);
    else this.#suspect = stuck ? startedAt : 0;
  }

  #lost(running: Running, cause: unknown): void {
    if (running !== this.#running) return;
    this.#running = undefined;
    this.#suspect = 0;
    clearInterval(this.#watch);
    void running.worker.terminate();
    if (!running.ready) {
      const error = new BoxError('BOX_ENGINE', 'The engine for plugins does not start', { cause });
      for (const box of [...this.#boxes.values()]) box.die(error);
      return;
    }
    const culprit = running.clock[CLOCK.startedAt]! > 0 ? running.clock[CLOCK.box] : undefined;
    for (const box of [...this.#boxes.values()]) {
      if (box.number === culprit) box.die(new BoxError('BOX_STUCK', 'The plugin got stuck and was stopped', { cause }));
      else box.restart();
    }
  }
}

export const createBoxes = (options: BoxesOptions): Boxes => new WorkerBoxes(options);
