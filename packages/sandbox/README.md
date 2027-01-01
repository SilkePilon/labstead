# @labstead/sandbox

Runs every plugin in its own sealed box. A box is one QuickJS engine compiled to WebAssembly, with its own memory. All boxes live in one worker thread, so a busy plugin does not block the web server.

## Use

```ts
import { createBoxes, RawJson } from '@labstead/sandbox';

const boxes = createBoxes({
  onHostCall: async ({ plugin, name, args, scope, signal }) => answer,
  onLog: ({ plugin, level, text }) => {},
  onDead: (box, error) => {},
});

const box = await boxes.open({ plugin: 'pool-heater', code, sourceMap, limits: { memoryMb: 32 } });
box.manifest;
await box.call(['actions', 'turn it on'], [true], { timeoutMs: 5000, signal, scope: { user: 'alex' } });
box.usage();
box.close();
await boxes.close();
```

- `manifest` is the default export as JSON. A function becomes `{ "$function": true }`.
- `call` takes the path of a function in the default export. Only own properties count, so `constructor` and `__proto__` lead nowhere.
- `timeoutMs` is 30 seconds by default and counts until the result is there. `Infinity` switches it off, for a call that watches something.
- `scope` stays on the host. Every host call of that call carries it, so the host knows who asked.
- `box.dead` is the error that stopped a box. Open the plugin again to continue.

### Values

Arguments and results are JSON, plus:

| Value | In the box | On the host |
|---|---|---|
| Bytes | `Uint8Array` | `Uint8Array` |
| Stream | async iterable | async iterable |
| `new RawJson(text, pick?)` | the parsed value | only as an answer or argument |

They can sit anywhere in a value, in both directions. Stream chunks are any value. A stream belongs to its call: a call that returned a stream stays open until the stream is done, closed with `break`, or aborted. A stream that nobody reads keeps its call open, so pass a `signal`.

At most 64 chunks or 256 KB wait on the sending side, so a slow reader holds the writer back.

### Large JSON

Pass the body of a response as `RawJson`. The host then does not parse it. With `pick` the worker parses it outside the box and only the picked fields go in, which is about twice as fast and keeps the box small:

```ts
new RawJson(text, ['items.*.metadata.name', ['items', '*', 'metadata', 'labels', 'app.kubernetes.io/name']]);
```

`*` means every item or key. Use a list when a key has a dot in it.

## Inside a box

| Name | What it does |
|---|---|
| `__host(name, args, { signal })` | Asks the host, gives a promise |
| `__call()` | The running call: `{ host, signal }`. Take it before the first `await` |
| `setTimeout`, `clearTimeout` | End with their call |
| `console` | Goes to `onLog`, 100 lines at once and 20 per second after that |
| `crypto.randomUUID`, `crypto.getRandomValues` | As on the web |
| `crypto.hash(name, data, encoding)` | md5, sha1, sha256, sha512 as hex, base64, base64url or bytes. Returns at once |
| `crypto.hmac(name, key, data, encoding)` | The same with a key |
| `URL`, `URLSearchParams`, `TextEncoder`, `TextDecoder`, `atob`, `btoa`, `structuredClone`, `AbortController`, `AbortSignal`, `DOMException`, `queueMicrotask`, `performance.now` | As on the web |

`Date` works, with the time zone of the host: `toISOString`, `Date.parse`, `getHours`. There is no `Intl`. `toLocaleString` ignores its language and time zone.

Not there: `fetch`, `setInterval`, `crypto.subtle`, `Event`, `ReadableStream`, `import`, `eval`, `new Function`.

Nothing outlives its call. When a call ends, its timers, streams and open host calls end too. A host call without `await` is aborted.

`__host` and `setTimeout` belong to the call whose event is being handled. When two calls wait for one shared promise, that can be the other call. `__call().host` always belongs to the call that took it.

## Building a plugin

One file, `format: 'esm'`, `target: 'es2023'`, `platform: 'neutral'`, everything bundled, an external source map. The default export must be an object. Waiting for the host or a timer while loading is an error.

```ts
await build({ entryPoints, bundle: true, format: 'esm', target: 'es2023', platform: 'neutral', sourcemap: 'external' });
```

## Limits

| Limit | Default | When it is reached |
|---|---|---|
| `memoryMb` | 64 | The box stops, `BOX_MEMORY` |
| `stackKb` | 256 | The box stops, `BOX_STACK` |
| `sliceMs` | 250 | The call fails, `BOX_SLICE`. When the plugin still does not stop: `BOX_RUNAWAY` |
| `messageMb` | 4 | The message is refused, `BOX_LIMIT` |
| Host calls at the same time | 256 | `BOX_LIMIT` |
| Timers at the same time | 1,000 | `BOX_LIMIT` |
| Plugin file | 5 MB | `BOX_LOAD` |

`sliceMs` is processor time without waiting for the host, so a slow computer does not stop a healthy plugin. Loading may take four times as long.

A caught stack overflow does not stop a box. One that ends a call does.

### Errors

`PluginError` comes from the plugin, with `name`, `message`, `code`, `details` and a stack that points to the TypeScript source. `BoxError` comes from the sandbox, with one of the codes above or `BOX_TIMEOUT`, `BOX_ABORTED`, `BOX_CLOSED`, `BOX_STUCK`, `BOX_RESTARTED`, `BOX_BROKEN`, `BOX_ENGINE`. Check the class before the code, because a plugin can write any code on its own errors.

An error thrown by `onHostCall` arrives in the box with its name, message, code and details, without the stack.

### Stuck code

A few built-in functions of the engine do not look at the time limit, for example `reverse` on a list of four billion empty places. The main thread watches the worker. After 2 seconds in one run, or 8 slices when that is longer, it stops the worker, the guilty box gets `BOX_STUCK` and all other boxes start again in a new worker. Their running calls fail with `BOX_RESTARTED` and what they kept in variables is gone.

## Security

What it protects against:

- Reading files, the environment, the network or the memory of the site or of another plugin. There is no function for it in the box.
- Endless loops, recursion, memory, promise chains, timers, logs and host calls.
- Code from strings and imports, so the file that was checked is the code that runs.
- Messages that pretend to be a stream or bytes, and `__proto__` keys in results.

What it does not protect against:

- What the host functions allow. Every right must be checked in `onHostCall`, with `scope` and `plugin`. Arguments are untrusted input.
- A plugin that mixes its own calls. It can use the answer of one call in another, so `scope` separates people only as far as the plugin is honest.
- A bug in the engine together with a bug in the WebAssembly of V8.
- Measuring time. `performance.now` and `Date.now` exist.
- Use of the processor by many short runs. Use `usage().busyMs` to see it.
- Error messages of the host. They go into the box as they are.

## Numbers

Measured with `pnpm bench` on a laptop (i9-13980HX, Node 26), not on a Raspberry Pi 5.

| What | Result |
|---|---|
| Start the worker and the first box | 65 ms |
| Open 40 empty boxes | 46 ms |
| Open 40 different plugins of 60 KB | 190 ms |
| Memory of an empty box | 0.5 MB |
| Memory of a box with a 60 KB plugin | 1.1 to 1.3 MB |
| Open a 60 KB plugin, first time and again | 4.7 ms and 2.1 ms |
| Call round trip | 0.03 to 0.05 ms |
| Parse 2 MB of JSON in the box | 15 ms |
| Response of 500 pods (1.9 MB) to rows, parsed in the box | 17 ms |
| The same with `pick` | 7 ms |
| Map and sort 500 pods that are already there | 0.7 ms |
| 1,000 stream lines | 2 ms |

WebAssembly memory never shrinks. A box that once parsed a large answer keeps that size until it is closed, `usage().memoryBytes` shows it.

## Why quickjs-wasi

`quickjs-wasi` 3.12 contains QuickJS-NG and had 25 releases from March to December 2026. `quickjs-emscripten` 0.32 is from February 2026. It gives every box its own WebAssembly instance and can copy a started engine: a new box is a copy of one that already has the runtime, and only the pages that are in use. It also brings `URL`, `TextEncoder` and `structuredClone` as WebAssembly. There are no native modules.

Bytecode is kept in the memory of the worker only. The engine does not check bytecode, so it must never come from a file that someone else can write.

The version is pinned, because opening a box leans on how `QuickJS.restore` copies memory. The tests fail when that changes.
