# Gemini

Lets the assistant answer with the models of Google.

## Connect

| Field | Value |
|---|---|
| API key | A key from [Google AI Studio](https://aistudio.google.com/api-keys). The button in the guide opens the page |

Connecting sends one question of a few words to a small model. Google may use questions of the free tier to improve its products.

## Models

The list of models comes from Google, without models for images, sound or vectors.

## Settings

| Setting | What |
|---|---|
| Monthly limit | In US dollars. The assistant stops until the next month when it is reached. When the price of a model is not known, $5 per million tokens in and $25 out are counted |

## What is sent

The question and the data that is needed for the answer: names, states, numbers and log lines. Passwords and keys in logs and files are hidden first.

## Tests

`pnpm exec vitest run gemini/` in `plugins` uses answers in the shape of the official documentation.
