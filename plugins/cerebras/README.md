# Cerebras

Lets the assistant answer with a few open models on the chips of Cerebras, which answer very fast.

## Connect

| Field | Value |
|---|---|
| API key | A key from the [Cloud Console](https://cloud.cerebras.ai), under API Keys |

Connecting reads the list of models and sends one question of a few words to the cheapest one.

## Models

The list for the key comes from Cerebras. What a model can do comes from its [public list](https://inference-docs.cerebras.ai/api-reference/models/public-models).

## Costs

Cerebras gives the price of its models in the public list, so the costs are exact. A model that is missing there gets the price of a table in `plugins/_models/known`, which counts as not exact.

| Setting | What |
|---|---|
| Monthly limit | In US dollars. The assistant stops until the next month when it is reached |

## What is sent

The question and the data that is needed for the answer: names, states, numbers and log lines. Passwords and keys in logs and files are hidden first.

## Tested with

No key was available. On 2027-01-01 one request with a made-up key went to the list of models and one to the chat at `api.cerebras.ai/v1`: the addresses are right, and the answer to a wrong key is understood. Everything else was tested with a fake made from the official documentation. The public list was not asked, its form comes from the documentation.

`pnpm exec vitest run cerebras/` in `plugins` runs the tests.
