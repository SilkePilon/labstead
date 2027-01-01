# Cohere

Lets the assistant answer with the Command models of Cohere.

## Connect

| Field | Value |
|---|---|
| API key | A key from the [dashboard](https://dashboard.cohere.com/api-keys). A trial key is free, with [at most 1,000 requests per month](https://docs.cohere.com/docs/rate-limits) |

Connecting reads the list of models and sends one question of a few words to the cheapest one.

## Models

The list comes from Cohere, without models for translation, pictures and research.

## Costs

Cohere does not give prices in its API. They come from a table in `plugins/_models/known`, made from [models.dev](https://models.dev) on the date in the file, and count as not exact. For a model that is not in the table, $5 per million tokens in and $25 out are counted. The price of Command A+ is not known.

| Setting | What |
|---|---|
| Monthly limit | In US dollars. The assistant stops until the next month when it is reached |

## What is sent

The question and the data that is needed for the answer: names, states, numbers and log lines. Passwords and keys in logs and files are hidden first.

The plugin does not ask for the number of tokens in the stream, because the documentation does not name that field. When Cohere does not send the number, the site counts the text and marks the costs as not exact.

## Tested with

No key was available. On 2027-01-01 one request with a made-up key went to the list of models and one to the chat at `api.cohere.com` and `api.cohere.ai/compatibility/v1`: the addresses are right, and the answer to a wrong key is understood. Everything else was tested with a fake made from the official documentation.

`pnpm exec vitest run cohere/` in `plugins` runs the tests.
