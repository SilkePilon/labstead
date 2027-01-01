import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { EvalFlags, type ExtensionDescriptor, type JSValueHandle, QuickJS, type Snapshot } from 'quickjs-wasi';

const PAGE = 4096;
const SOURCE = new URL('../', import.meta.url);
const SUFFIX = import.meta.url.endsWith('.ts') ? '.ts' : '.js';
const ENTRY = `guest/main${SUFFIX}`;
const RAW = ['emit', 'owner', 'random', 'digest'] as const;
const MODULES = [
  ...[
    'abort',
    'calls',
    'codec',
    'console',
    'crypto',
    'errors',
    'host',
    'main',
    'raw',
    'scope',
    'seal',
    'streams',
    'timers',
  ].map((name) => `guest/${name}${SUFFIX}`),
  ...['codec', 'reader', 'source'].map((name) => `shared/${name}${SUFFIX}`),
];

export type RawFunctions = Record<(typeof RAW)[number], (...args: JSValueHandle[]) => JSValueHandle>;

export interface EngineOptions {
  memoryBytes: number;
  stackBytes: number;
  interrupt: () => boolean;
}

export interface Engine {
  clone(options: EngineOptions): Promise<{ vm: QuickJS; receive: JSValueHandle }>;
}

const compile = async (name: string) =>
  WebAssembly.compile(await readFile(new URL(import.meta.resolve(`quickjs-wasi/${name}`))));

async function readGuest(): Promise<Map<string, string>> {
  const read = async (name: string): Promise<[string, string]> => {
    const text = await readFile(new URL(name, SOURCE), 'utf8');
    return [name, SUFFIX === '.ts' ? stripTypeScriptTypes(text) : text];
  };
  return new Map(await Promise.all(MODULES.map(read)));
}

function filledPages(memory: Uint8Array): { at: number; bytes: Uint8Array }[] {
  const zero = Buffer.alloc(PAGE);
  const pages: { at: number; bytes: Uint8Array }[] = [];
  for (let at = 0; at < memory.length; at += PAGE) {
    const bytes = memory.slice(at, at + PAGE);
    if (!zero.equals(bytes)) pages.push({ at, bytes });
  }
  return pages;
}

const closedModules = {
  normalize: (_from: string, to: string) => `closed:${to}`,
  load: (name: string): string => {
    const error = new TypeError(`A plugin is one file and cannot import ${name.slice('closed:'.length)}`);
    error.stack = '';
    throw error;
  },
};

export async function startEngine(): Promise<Engine> {
  const [wasm, url, encoding, clone, guest] = await Promise.all([
    compile('quickjs.wasm'),
    compile('url.so'),
    compile('encoding.so'),
    compile('structured-clone.so'),
    readGuest(),
  ]);
  const extensions: ExtensionDescriptor[] = [
    { name: 'url', wasm: url },
    { name: 'encoding', wasm: encoding },
    { name: 'structured-clone', wasm: clone },
  ];
  const base = await QuickJS.create({
    wasm,
    extensions,
    moduleLoader: {
      normalize: (from, to) => new URL(to, new URL(from, 'box:/')).pathname.slice(1),
      load: (name) => {
        const code = guest.get(name);
        if (code === undefined) throw new Error(`Unknown module ${name}`);
        return code;
      },
    },
  });
  const holder = base.newObject();
  for (const name of RAW)
    holder.setProp(
      name,
      base.newFunction(name, () => base.undefined),
    );
  base.global.setProp('__raw', holder);
  const loading = base.evalCode(guest.get(ENTRY) as string, ENTRY, EvalFlags.TYPE_MODULE);
  base.executePendingJobs();
  const loaded = await base.resolvePromise(loading);
  if ('error' in loaded) throw new Error(`The box runtime does not start: ${loaded.error.toString()}`);
  const token = base.exportHandle(loaded.value.getProp('receive'));
  base.runGC();
  const { memory: image, ...snapshot } = base.snapshot();
  const pages = filledPages(image);
  const { byteLength } = image;
  base.dispose();

  return {
    async clone({ memoryBytes, stackBytes, interrupt }) {
      let memory: WebAssembly.Memory;
      const sparse = {
        byteLength,
        get length() {
          const target = new Uint8Array(memory.buffer);
          for (const page of pages) target.set(page.bytes, page.at);
          return 0;
        },
      };
      const vm = await QuickJS.restore({ ...snapshot, memory: sparse as unknown as Uint8Array } satisfies Snapshot, {
        wasm,
        extensions,
        memoryLimit: memoryBytes,
        maxStackSize: stackBytes,
        interruptHandler: interrupt,
        moduleLoader: closedModules,
        wasi: (shared) => {
          memory = shared;
          return { fd_write: () => 8 };
        },
      });
      return { vm, receive: vm.importHandle(token) };
    },
  };
}
