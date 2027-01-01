# Qwen

Lets the assistant answer with Qwen and other models on Alibaba Cloud Model Studio.

## Connect

| Field | Value |
|---|---|
| API key | A key from [Model Studio](https://modelstudio.console.alibabacloud.com/ap-southeast-1/settings/api-key). The key of a Coding Plan or Token Plan does not work here |
| Region | The one in which the key was made. A key does not work in another one |
| Workspace ID | Only for Frankfurt, Virginia and Tokyo. It is the first part of the API Host that is shown with the new key |

Connecting reads the list of models and sends one question of a few words to the cheapest one.

## Models

The list comes from Model Studio. Models for vectors, pictures and sound are left out.

## Costs

Model Studio does not give prices in its API. They come from a table in `plugins/_models/known`, made from [models.dev](https://models.dev) on the date in the file, and count as not exact. For a model that is not in the table, $5 per million tokens in and $25 out are counted. The prices are those of Singapore. Other regions can differ.

| Setting | What |
|---|---|
| Monthly limit | In US dollars. The assistant stops until the next month when it is reached |

## What is sent

The question and the data that is needed for the answer: names, states, numbers and log lines. Passwords and keys in logs and files are hidden first.

## Tested with

No key was available. On 2027-01-01 one request with a made-up key went to the list of models and one to the chat at `dashscope-intl.aliyuncs.com/compatible-mode/v1`: the addresses are right, and the answer to a wrong key is understood. Everything else was tested with a fake made from the official documentation. The addresses of the other regions come from [the documentation](https://www.alibabacloud.com/help/en/model-studio/regions) and were not tried.

`pnpm exec vitest run qwen/` in `plugins` runs the tests.
