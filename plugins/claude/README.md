# Claude

Lets the assistant answer with the models of Anthropic.

## Connect

| Field | Value |
|---|---|
| API key | A key from the [Claude Console](https://platform.claude.com/keys/api-keys). The button in the guide opens the page |

Connecting sends one question of a few words to the smallest model. It shows that the key works and that there is credit, and costs less than 0.001 cents.

## Models

Claude Opus 5.6 is the first choice, Claude Sonnet 5.6 and Claude Haiku 5.5 are next. Newer models appear by themselves.

## Settings

| Setting | What |
|---|---|
| Monthly limit | In US dollars. The assistant stops until the next month when it is reached. When the price of a model is not known, $5 per million tokens in and $25 out are counted |

## What is sent

The question and the data that is needed for the answer: names, states, numbers and log lines. Passwords and keys in logs and files are hidden first.

## Tests

`pnpm exec vitest run claude/` in `plugins` uses answers in the shape of the official documentation.
