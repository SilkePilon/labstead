# DeepSeek

Lets the assistant answer with the models of DeepSeek. They are cheap, and questions are processed in China.

## Connect

| Field | Value |
|---|---|
| API key | A key from the [DeepSeek platform](https://platform.deepseek.com/api_keys). The account needs a balance |

Connecting reads the list of models and sends one question of a few words to the cheapest one.

## Models

The list comes from DeepSeek. All its models can use tools. Thinking is turned off, because with tools DeepSeek [refuses a chat](https://api-docs.deepseek.com/guides/thinking_mode) in which earlier thinking is missing, and the site does not keep that.

## Costs

DeepSeek does not give prices in its API. They come from a table in `plugins/_models/known`, made from [models.dev](https://models.dev) on the date in the file, and count as not exact. For a model that is not in the table, $5 per million tokens in and $25 out are counted. DeepSeek charges half outside [its busy hours](https://api-docs.deepseek.com/quick_start/pricing). The full price is counted, so the real costs are the same or lower.

| Setting | What |
|---|---|
| Monthly limit | In US dollars. The assistant stops until the next month when it is reached |

## What is sent

The question and the data that is needed for the answer: names, states, numbers and log lines. Passwords and keys in logs and files are hidden first.

## Tested with

No key was available. On 2027-01-01 one request with a made-up key went to the list of models and one to the chat at `api.deepseek.com`: the addresses are right, and the answer to a wrong key is understood. Everything else was tested with a fake made from the official documentation.

`pnpm exec vitest run deepseek/` in `plugins` runs the tests.
