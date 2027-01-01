# LocalAI

Lets the assistant answer with a model in [LocalAI](https://localai.io). No data leaves the network.

## Connect

| Field | Value |
|---|---|
| Address | Where LocalAI answers, for example `http://192.0.2.10:8080` |
| API key | Only when LocalAI was started with `LOCALAI_API_KEY` |

LocalAI in a container or cluster is found by itself, and the key is read after a click.

## Prepare LocalAI

Install a model for chats in LocalAI and set its `context_size` to 16,000 or more.

## Models

Models for other things, such as sound and pictures, are left out. LocalAI names tools only for some models that can use them, so those come first and the others are shown too. Thinking is turned off.

## Tested with

LocalAI 5.3.1 from `quay.io/go-skynet/local-ai` on 2027-01-01, with a key and Qwen3 0.6B: finding, connecting, and a streamed answer with a tool call.

`pnpm exec vitest run localai/` in `plugins` runs the tests.
