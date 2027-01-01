# Limits

Every plugin runs in its own sealed box: a small JavaScript engine without files, network or access to the site. Everything it can do goes through `lab`. That is why a plugin from a stranger can be tried without much risk.

## What exists in the box

- JavaScript up to ES2023, and TypeScript, which is built into it.
- `URL`, `URLSearchParams`, `TextEncoder`, `TextDecoder`, `atob`, `btoa`, `structuredClone`.
- `AbortController`, `setTimeout`, `clearTimeout`, `console`.
- `crypto.randomUUID` and `crypto.getRandomValues`. For hashes use `lab.hash`.
- `Date`, with the time zone of the server.

## What does not exist

| Missing | Instead |
|---|---|
| `fetch` | `lab.get`, `lab.fetch` |
| `setInterval` | `every` of a collector, or a loop with `lab.sleep` in `watch` |
| `process`, `Buffer`, `node:` modules | `Uint8Array`, `TextEncoder`, `atob` |
| `Intl`, and dates in words | Give the time, the site writes it |
| `eval`, `new Function`, `import()` | Nothing. Everything is in one bundle |
| Files | `lab.keep`, or `lab.read` on a machine |

Packages from npm work when they only need JavaScript itself. Look at the size first: `pnpm plugin build` prints it.

## Numbers

| What | Limit |
|---|---|
| Memory of one connection | 64 MB |
| Working without a pause | 500 ms. Loading may take 2 seconds |
| `connect.test` | 25 seconds |
| A collector | 20 seconds, or its interval when that is longer, up to 2 minutes |
| An action | 2 minutes, or its `timeout`, up to 6 hours |
| A question | 30 seconds |
| `receiver` | 10 seconds, or its `wait`, up to a minute |
| A request | 30 seconds, or its `timeout` |
| An answer | 50 MB |
| Requests at the same time | 16 per connection, and 8 to the same service. More wait |
| Data | 200 MB per minute. More waits |
| Open streams and sockets | 128 and 48 |
| The bundle | 5 MB. `check` allows 600 KB in the catalog |

"Working" means calculating. Waiting for an answer does not count. A plugin that works too long gets an error, and the other plugins do not notice it. After a loop that never ends, or when the memory is full, only its own box starts again.

Aim much lower. The site has to run on a Raspberry Pi 5 with dozens of plugins. Most connections need about 2 MB and a few milliseconds.

- Ask for a page or a part when the service can, not for everything.
- Use `watch` when the service tells about changes.
- Read slow things, such as sizes, less often than the state.

Requests that only read are tried three times when the connection breaks, or when the service answers 429, 502, 503 or 504.

## What stays

Variables live as long as the box. They are gone after a restart, so they are only good to save work. What must stay goes into `lab.keep`:

```ts lab
const seen = (await lab.keep.get<number>('seen')) ?? 0;
await lab.keep.set('seen', seen + 1);
await lab.keep.delete('old');
```

Each connection can keep 500 values and 1 MB together. Do not keep history there: a field with `history` does that better. Never keep a secret.

## Security

**What the box prevents.** A plugin cannot read files or variables of the server, see another plugin, or open a connection that is not allowed. It never sees a key: `lab.secret()` gives a mark, and the real value goes in when the request leaves. When a service sends the key back, it is hidden again if it has 8 characters or more.

**What people decide.** Actions, commands on machines and new hosts need their permission.

**What it cannot prevent.** A plugin can send what it reads to the hosts it may talk to. That is why `reach` is shown, and why it should be short. A plugin that may run commands on a machine can do everything there.

**What a plugin should do itself:**

- Put values into paths with `encodeURIComponent`. An id can contain anything.
- Never build a shell command from a value without quotes around it. Send the value as `input` when that is possible.
- Never write a secret or a complete answer to the log.
- Ask for the least access that works.
