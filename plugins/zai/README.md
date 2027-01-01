# Z.ai

Lets the assistant answer with the GLM models of Z.ai.

## Connect

| Field | Value |
|---|---|
| API key | A *Standard API Key* from [Z.ai](https://z.ai/manage-apikey/apikey-list). The key of a GLM Coding Plan does not work here |
| Region | The one in which the key was made. A key does not work in another one |

Connecting reads the list of models and sends one question of a few words to the cheapest one.

## Models

The list comes from Z.ai. The documentation does not name this list, so the plugin uses the table in `plugins/_models/known` when it is gone. Models before GLM-5.2 are left out, because they refuse the setting for thinking.

## Costs

Z.ai does not give prices in its API. They come from a table in `plugins/_models/known`, made from [models.dev](https://models.dev) on the date in the file, and count as not exact. For a model that is not in the table, $5 per million tokens in and $25 out are counted.

| Setting | What |
|---|---|
| Monthly limit | In US dollars. The assistant stops until the next month when it is reached |

## What is sent

The question and the data that is needed for the answer: names, states, numbers and log lines. Passwords and keys in logs and files are hidden first.

Thinking is set to low, because the service counts it as part of the answer and the highest level takes minutes.

## Tested with

No key was available. On 2027-01-01 one request with a made-up key went to the list of models and one to the chat at `api.z.ai/api/paas/v4`: the addresses are right, and the answer to a wrong key is understood. Everything else was tested with a fake made from the official documentation. The address of the region China comes from the documentation and was not tried.

`pnpm exec vitest run zai/` in `plugins` runs the tests.
