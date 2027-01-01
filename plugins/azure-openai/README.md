# Azure OpenAI

Lets the assistant answer with models that are deployed in an own Azure resource.

## Connect

| Field | Value |
|---|---|
| Endpoint | The address of the resource, for example `https://my-resource.openai.azure.com`. `https://my-resource.services.ai.azure.com` works too. Without a path |
| API key | One of the two keys of the resource |
| Deployment name | The name that was chosen when the model was deployed. Several names with a comma between them |

Connecting sends one question of a few words to the cheapest deployment.

## Models

Azure has no list of deployments for this key, so the names are entered by hand. The plugin uses the [v1 API](https://learn.microsoft.com/en-us/azure/foundry/openai/api-version-lifecycle) and its Responses API. The model has to support both, and tools.

## Costs

When the name of a deployment is the name of its model, the price comes from a table in `plugins/_models/known`, made from [models.dev](https://models.dev), and counts as not exact. For another name, $5 per million tokens in and $25 out are counted.

| Setting | What |
|---|---|
| Monthly limit | In US dollars. The assistant stops until the next month when it is reached |

## What is sent

The question and the data that is needed for the answer: names, states, numbers and log lines. Passwords and keys in logs and files are hidden first.

## Tested with

No resource was available. On 2027-01-01 one request with a made-up key went to the list of models and one to the chat at the shared address `eastus.api.cognitive.microsoft.com/openai/v1`, and the answer to a wrong key is understood. The Responses API at an own resource was not tried. Everything else was tested with a fake made from the official documentation.

`pnpm exec vitest run azure-openai/` in `plugins` runs the tests.
