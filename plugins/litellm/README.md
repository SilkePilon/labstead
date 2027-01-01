# LiteLLM

Lets the assistant answer with the models behind a [LiteLLM](https://docs.litellm.ai) proxy.

## Connect

| Field | Value |
|---|---|
| Address | Where the proxy answers, for example `http://192.0.2.10:4000` |
| API key | A virtual key. The master key works too, but can do everything |

LiteLLM in a container or cluster is found by itself, and the key in `LITELLM_MASTER_KEY` is read after a click.

## Prepare LiteLLM

Give the models a name without `*`. A name with a star stands for many models, and those are not shown.

## Models

Only models for chats are shown, without those that LiteLLM marks as unable to use tools.

## Costs

LiteLLM gives the price of each model, and the site counts with it. For a model without a price, also one at home, $5 per million tokens in and $25 out are counted as not exact. Set `input_cost_per_token` and `output_cost_per_token` to `0` in LiteLLM for a model at home.

| Setting | What |
|---|---|
| Monthly limit | In US dollars. The assistant stops until the next month when it is reached |

## Tested with

Not with a real proxy yet. The fake follows the documentation of LiteLLM, read on 2027-01-01.

`pnpm exec vitest run litellm/` in `plugins` runs the tests.
