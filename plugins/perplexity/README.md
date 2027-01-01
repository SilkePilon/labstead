# Perplexity

Lets the assistant answer through the [Agent API](https://docs.perplexity.ai/docs/agent-api/quickstart) of Perplexity, with models of several makers.

## Connect

| Field | Value |
|---|---|
| API key | A key from the [Perplexity console](https://console.perplexity.ai/project/keys) |

Connecting reads the list of models and sends one question of a few words to the cheapest one.

## Models

The list comes from Perplexity. The older Sonar API cannot use tools, the Agent API can. Models of Google are left out: they want a signature of each tool call back, which the site does not keep.

## Costs

Perplexity gives the price of every model in its list, so the costs are exact. Searching the web is not used.

| Setting | What |
|---|---|
| Monthly limit | In US dollars. The assistant stops until the next month when it is reached |

## What is sent

The question and the data that is needed for the answer: names, states, numbers and log lines. Passwords and keys in logs and files are hidden first.

## Tested with

No key was available. On 2027-01-01 one request with a made-up key went to the list of models and one to the chat at `api.perplexity.ai/v1`: the addresses are right, and the answer to a wrong key is understood. Everything else was tested with a fake made from the official documentation.

`pnpm exec vitest run perplexity/` in `plugins` runs the tests.
