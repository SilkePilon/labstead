import { syncBuiltinESMExports } from 'node:module';
import threads from 'node:worker_threads';
import './clock.js';

const { Worker } = threads;
threads.Worker = class extends Worker {
  constructor(file, options = {}) {
    super(file, {
      ...options,
      env: { ...options.env, SHOT_TIME: String(Date.now()) },
      execArgv: [...(options.execArgv ?? []), '--import', new URL('./clock.js', import.meta.url).href],
    });
  }
};
syncBuiltinESMExports();
