# LM Studio

Lets the assistant answer with a model in LM Studio 0.4 or newer. No data leaves the network.

## Connect

| Field | Value |
|---|---|
| Address | Where the server answers, for example `http://192.0.2.10:1234` |
| API token | Only when [authentication](https://lmstudio.ai/docs/developer/core/authentication) is on |

Turn on *Serve on Local Network* in the server settings, otherwise only the PC itself can reach it. Load the model with a context of 16,000 tokens or more.

Only models that were trained to use tools are shown. Loaded models come first.

## Tests

`pnpm exec vitest run lmstudio/` in `plugins` uses the answer from the [official documentation](https://lmstudio.ai/docs/developer/rest/list).
