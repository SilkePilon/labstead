# Fireworks AI

Lets the assistant answer with many open models through one key.

## Connect

| Field | Value |
|---|---|
| API key | A key from the [settings of Fireworks AI](https://app.fireworks.ai/settings/users/api-keys) |

Connecting reads the list of models and sends one question of a few words to the cheapest one.

## Models

The list comes from Fireworks AI, which says for each model whether it can use tools. Only models without an own server are shown.

## Costs

Fireworks AI does not give prices in its API. They come from a table in `plugins/_models/known`, made from [models.dev](https://models.dev) on the date in the file, and count as not exact. For a model that is not in the table, $5 per million tokens in and $25 out are counted.

| Setting | What |
|---|---|
| Monthly limit | In US dollars. The assistant stops until the next month when it is reached |

## What is sent

The question and the data that is needed for the answer: names, states, numbers and log lines. Passwords and keys in logs and files are hidden first.

## Tested with

No key was available. On 2027-01-01 one request with a made-up key went to the list of models and one to the chat at `api.fireworks.ai`: the addresses are right, and the answer to a wrong key is understood. Everything else was tested with a fake made from the official documentation.

`pnpm exec vitest run fireworks/` in `plugins` runs the tests.
