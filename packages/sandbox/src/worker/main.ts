import { parentPort, workerData } from 'node:worker_threads';
import { CLOCK, now, type Packet, type ToWorker } from '../shared/protocol.ts';
import { type Engine, startEngine } from './engine.ts';
import { type Surroundings, VmBox } from './vm-box.ts';

const port = parentPort!;
const clock = workerData as Float64Array;
const boxes = new Map<number, VmBox>();

const around: Surroundings = {
  post: (packet) => port.postMessage(packet),
  running: (box) => {
    clock[CLOCK.box] = box;
    clock[CLOCK.startedAt] = now();
  },
  idle: () => {
    clock[CLOCK.startedAt] = 0;
  },
  bytecode: new Map(),
};

function route(engine: Engine, message: ToWorker): void {
  if (!('type' in message)) {
    boxes.get(message.box)?.deliver(message.op, message.args, message.payload);
  } else if (message.type === 'open') {
    const box = new VmBox(message.request, around);
    boxes.set(message.request.box, box);
    void box.open(engine);
  } else {
    boxes.get(message.box)?.close();
    boxes.delete(message.box);
  }
}

const engine = await startEngine();
port.on('message', (message: ToWorker) => route(engine, message));
port.postMessage({ box: 0, op: 'ready', args: [] } satisfies Packet);
