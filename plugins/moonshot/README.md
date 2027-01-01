# Kimi

Lets the assistant answer with the Kimi models of Moonshot AI.

## Connect

| Field | Value |
|---|---|
| API key | A key from the [Kimi API Platform](https://platform.kimi.ai/console/api-keys). The account needs a balance |
| Region | The one in which the key was made. A key does not work in another one |

Connecting reads the list of models and sends one question of a few words to the cheapest one.

## Models

The list comes from Moonshot AI. All models can use tools. Kimi K2 and older are left out, because they refuse the setting for thinking.

## Costs

Moonshot AI does not give prices in its API. They come from a table in `plugins/_models/known`, made from [models.dev](https://models.dev) on the date in the file, and count as not exact. For a model that is not in the table, $5 per million tokens in and $25 out are counted. For the region China the prices of the international region are used.

| Setting | What |
|---|---|
| Monthly limit | In US dollars. The assistant stops until the next month when it is reached |

## What is sent

The question and the data that is needed for the answer: names, states, numbers and log lines. Passwords and keys in logs and files are hidden first.

Thinking is set to low, because the service counts it as part of the answer and the highest level takes minutes.

## Tested with

No key was available. On 2027-01-01 one request with a made-up key went to the list of models and one to the chat at `api.moonshot.ai/v1`: the addresses are right, and the answer to a wrong key is understood. Everything else was tested with a fake made from the official documentation. The address of the region China comes from the documentation and was not tried.

`pnpm exec vitest run moonshot/` in `plugins` runs the tests.
