# Hugging Face

Lets the assistant answer with open models through Inference Providers. Hugging Face sends each question to one of many providers.

## Connect

| Field | Value |
|---|---|
| API key | A token from [this page](https://huggingface.co/settings/tokens/new?ownUserPermissions=inference.serverless.write&tokenType=fineGrained), which has the right permission selected |

Connecting reads the list of models and sends one question of a few words to the cheapest one.

## Models

The list comes from Hugging Face. Only models that can use tools at a provider that answers right now are shown.

## Costs

Each provider has its own price, and Hugging Face chooses the provider. The highest price is counted, so the real costs are the same or lower. They count as not exact.

| Setting | What |
|---|---|
| Monthly limit | In US dollars. The assistant stops until the next month when it is reached |

## What is sent

The question and the data that is needed for the answer: names, states, numbers and log lines. Passwords and keys in logs and files are hidden first.

## Tested with

No token was available. On 2027-01-01 one request with a made-up token went to the list of models and one to the chat at `router.huggingface.co/v1`. The list is public and a part of it is used in the tests. The answer to a wrong token is understood. Everything else was tested with a fake made from the official documentation.

`pnpm exec vitest run huggingface/` in `plugins` runs the tests.
