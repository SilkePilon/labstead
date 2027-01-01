# Groq

Lets the assistant answer with open models on the chips of Groq, which answer very fast. This is not Grok, the assistant of xAI.

## Connect

| Field | Value |
|---|---|
| API key | A key from the [Groq console](https://console.groq.com/keys) |

Connecting reads the list of models and sends one question of a few words to the cheapest one.

## Models

The list comes from Groq. All models for text [can use tools](https://console.groq.com/docs/tool-use/overview). Models for sound and for safety checks are left out, and so is Compound, which only uses its own tools.

## Costs

Groq does not give prices in its API. They come from a table in `plugins/_models/known`, made from [models.dev](https://models.dev) on the date in the file, and count as not exact. For a model that is not in the table, $5 per million tokens in and $25 out are counted.

| Setting | What |
|---|---|
| Monthly limit | In US dollars. The assistant stops until the next month when it is reached |

## What is sent

The question and the data that is needed for the answer: names, states, numbers and log lines. Passwords and keys in logs and files are hidden first.

Without a paid plan the limits per minute are low. A long question can reach them, and the assistant then says that there were too many questions.

## Tested with

No key was available. On 2027-01-01 one request with a made-up key went to the list of models and one to the chat at `api.groq.com/openai/v1`: the addresses are right, and the answer to a wrong key is understood. Everything else was tested with a fake made from the official documentation.

`pnpm exec vitest run groq/` in `plugins` runs the tests.
