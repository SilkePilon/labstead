# NVIDIA

Lets the assistant answer with open models on the computers of NVIDIA.

## Connect

| Field | Value |
|---|---|
| API key | A key from [build.nvidia.com](https://build.nvidia.com/models). Any model page has the button |

Connecting reads the list of models and sends one question of a few words to the cheapest one.

## Models

The list comes from NVIDIA, but it also has models for vectors, pictures and proteins without saying so. Only models that the table in `plugins/_models/known` has with tools are shown, so a new model appears after an update of the site.

## Costs

Using the models this way is free, with a limit per minute. Nothing is counted.

| Setting | What |
|---|---|
| Monthly limit | In US dollars. The assistant stops until the next month when it is reached |

## What is sent

The question and the data that is needed for the answer: names, states, numbers and log lines. Passwords and keys in logs and files are hidden first.

## Tested with

No key was available. On 2027-01-01 one request with a made-up key went to the list of models and one to the chat at `integrate.api.nvidia.com/v1`. The list is public and is used in the tests. The chat answered that the model in the question was retired, so the answer to a wrong key was not seen and comes from the general rules for status 401 and 403. Everything else was tested with a fake.

`pnpm exec vitest run nvidia/` in `plugins` runs the tests.
