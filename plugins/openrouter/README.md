# OpenRouter

Lets the assistant answer with hundreds of models through one key.

## Connect

| Field | Value |
|---|---|
| API key | A key from [OpenRouter](https://openrouter.ai/settings/keys). A credit limit on the key is a good idea |

Connecting asks OpenRouter about the key, which is free, and shows the credit that is left on it.

## Models

Only models that can use tools are listed. Prices come from OpenRouter, so the costs are exact.

## Settings

| Setting | What |
|---|---|
| Monthly limit | In US dollars. The assistant stops until the next month when it is reached. When the price of a model is not known, $5 per million tokens in and $25 out are counted |

## What is sent

The question and the data that is needed for the answer: names, states, numbers and log lines. Passwords and keys in logs and files are hidden first.

## Tests

`pnpm exec vitest run openrouter/` in `plugins` uses answers in the shape of the official documentation.
