# Amazon Bedrock

Lets the assistant answer with open models on AWS. Bedrock also has Claude, GPT and Grok, but at other addresses with other rules. Use the plugins of their makers for those.

## Connect

| Field | Value |
|---|---|
| API key | A [long-term API key](https://docs.aws.amazon.com/bedrock/latest/userguide/api-keys.html) from the Bedrock console. AWS advises it only for trying things out, but a short-term key ends after 12 hours |
| Region | The one in which the key was made. A key does not work in another one |

Connecting reads the list of models and sends one question of a few words to the cheapest one.

## Models

The list comes from Bedrock. It does not say what a model can do, so only models that the table in `plugins/_models/known` has with tools are shown. A new model appears after an update of the site.

## Costs

Bedrock does not give prices in its API. They come from a table in `plugins/_models/known`, made from [models.dev](https://models.dev) on the date in the file, and count as not exact. For a model that is not in the table, $5 per million tokens in and $25 out are counted. Prices differ per region.

| Setting | What |
|---|---|
| Monthly limit | In US dollars. The assistant stops until the next month when it is reached |

## What is sent

The question and the data that is needed for the answer: names, states, numbers and log lines. Passwords and keys in logs and files are hidden first.

## Tested with

No key was available. On 2027-01-01 one request with a made-up key went to the list of models at `bedrock-mantle.us-east-1.api.aws/v1` and one to the chat at `bedrock-runtime.us-east-1.amazonaws.com/openai/v1`. The plugin uses the first address for both, as [the documentation](https://docs.aws.amazon.com/bedrock/latest/userguide/inference-chat-completions.html) describes, so the chat at that address was not tried. Everything else was tested with a fake.

`pnpm exec vitest run bedrock/` in `plugins` runs the tests.
