# llama.cpp

Lets the assistant answer with a model on `llama-server`, the server of [llama.cpp](https://github.com/ggml-org/llama.cpp). No data leaves the network.

## Connect

| Field | Value |
|---|---|
| Address | Where the server answers, for example `http://192.0.2.10:8080` |
| API key | Only when the server was started with `--api-key` or `LLAMA_API_KEY` |

A server in a container or cluster is found by itself, and a key in `LLAMA_API_KEY` is read after a click.

## Prepare llama.cpp

| Setting | Value | Why |
|---|---|---|
| `--host` | `0.0.0.0` | Without it only the machine itself can reach the server |
| `--ctx-size` | `16384` or more | With less, a question does not fit |
| `--parallel` | `1` | The context is divided over the questions at the same time |

## Models

With one model, the server says whether it can use tools, and a model without them is refused. A server with several models (router mode) does not say that before a model is loaded, so all its models for text are shown. Thinking is turned off, because it makes small models much slower.

## Tested with

llama.cpp b13880 from `ghcr.io/ggml-org/llama.cpp:server` on 2027-01-01, with a key and Qwen3 0.6B: finding, connecting, and a streamed answer with a tool call. Router mode was tested with a fake made from the [documentation](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md).

`pnpm exec vitest run llama-cpp/` in `plugins` runs the tests.
