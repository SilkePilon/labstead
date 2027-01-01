# vLLM

Lets the assistant answer with a model on a [vLLM](https://docs.vllm.ai) server. No data leaves the network.

## Connect

| Field | Value |
|---|---|
| Address | Where vLLM answers, for example `http://192.0.2.10:8000` |
| API key | Only when vLLM was started with `--api-key` or `VLLM_API_KEY` |

vLLM in a container or cluster is found by itself, and a key in `VLLM_API_KEY` is read after a click.

## Prepare vLLM

vLLM only uses tools with `--enable-auto-tool-choice` and `--tool-call-parser`. Which parser fits a model stands in [Tool calling](https://docs.vllm.ai/en/latest/features/tool_calling.html). Connecting tries it, and says so when they are missing.

## Models

All models of the server are shown, also adapters.

## Tested with

Not with a real server, because vLLM needs a graphics card with much memory. The fake follows the documentation of vLLM, read on 2027-01-01.

`pnpm exec vitest run vllm/` in `plugins` runs the tests.
