# Ollama

Lets the assistant answer with a model on a machine at home. No data leaves the network.

## Connect

| Field | Value |
|---|---|
| Address | Where Ollama answers, for example `http://192.0.2.10:11434` |
| Access token | Only when a proxy in front of Ollama asks for one |

Ollama in a container or cluster is found by itself. On another machine in the network it is found when it listens to more than `127.0.0.1`.

## Prepare Ollama

| Setting | Value | Why |
|---|---|---|
| `OLLAMA_HOST` | `0.0.0.0` | Without it only the machine itself can reach Ollama |
| `OLLAMA_CONTEXT_LENGTH` | `16384` | With [the usual 4,096](https://docs.ollama.com/faq) the beginning of a question is cut off without a warning |

Only models that can use tools are shown. With `qwen3.5:4b`, 49 of 60 answers in our own test were good, so choose a larger one when the hardware allows it. Thinking is turned off, because it makes small models much slower.

## Tests

`pnpm exec vitest run ollama/` in `plugins`. `live.test.ts` runs against a real server when `OLLAMA_URL` is set.
