# OpenAI

Lets the assistant answer with the models of OpenAI.

## Connect

| Field | Value |
|---|---|
| API key | A key from the [OpenAI dashboard](https://platform.openai.com/api-keys). The button in the guide opens the page |

Connecting sends one question of a few words to a small model. It shows that the key works and that there is credit.

## Models

The list of models comes from OpenAI, newest first, without models for images, sound or search.

## Settings

| Setting | What |
|---|---|
| Monthly limit | In US dollars. The assistant stops until the next month when it is reached. When the price of a model is not known, $5 per million tokens in and $25 out are counted |

## What is sent

The question and the data that is needed for the answer: names, states, numbers and log lines. Passwords and keys in logs and files are hidden first.

## Tests

`pnpm exec vitest run openai/` in `plugins` uses answers in the shape of the official documentation.
