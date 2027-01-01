# Grok

Lets the assistant answer with the Grok models of xAI.

## Connect

| Field | Value |
|---|---|
| API key | A key from the [console of xAI](https://console.x.ai/team/default/api-keys). The account needs credits |

Connecting reads the list of models and sends one question of a few words to the cheapest one.

## Models

The list comes from xAI, without models for images and video. Multi-agent models are left out, because they cannot use the tools of the site.

## Costs

xAI gives the price of every model in its list, so the costs are exact. Only the higher price for very long requests is not counted.

| Setting | What |
|---|---|
| Monthly limit | In US dollars. The assistant stops until the next month when it is reached |

## What is sent

The question and the data that is needed for the answer: names, states, numbers and log lines. Passwords and keys in logs and files are hidden first.

## Tested with

No key was available. On 2027-01-01 one request with a made-up key went to the list of models and one to the chat at `api.x.ai/v1`: the addresses are right, and the answer to a wrong key is understood. Everything else was tested with a fake made from the official documentation.

`pnpm exec vitest run xai/` in `plugins` runs the tests.
