# Together AI

Lets the assistant answer with many open models through one key.

## Connect

| Field | Value |
|---|---|
| API key | A key from the [API keys page](https://api.together.ai/settings/projects/~current/api-keys). Credits are needed first |

Connecting reads the list of models and sends one question of a few words to the cheapest one.

## Models

The list comes from Together AI. Only chat models with a price per token are shown, because the others need an own server there. The list is not in the current documentation, so the plugin reads both forms it had.

## Costs

Together AI gives the price of most models in its list. A missing price comes from a table in `plugins/_models/known`, made from [models.dev](https://models.dev), and counts as not exact.

| Setting | What |
|---|---|
| Monthly limit | In US dollars. The assistant stops until the next month when it is reached |

## What is sent

The question and the data that is needed for the answer: names, states, numbers and log lines. Passwords and keys in logs and files are hidden first.

The address for processing in the United States only is not offered, because it has few models and other prices.

## Tested with

No key was available. On 2027-01-01 one request with a made-up key went to the list of models and one to the chat at `api.together.ai/v1`: the addresses are right, and the answer to a wrong key is understood. Everything else was tested with a fake made from the official documentation.

`pnpm exec vitest run together/` in `plugins` runs the tests.
