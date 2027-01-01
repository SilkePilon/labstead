# Custom model

Lets the assistant answer with any service that works like the API of OpenAI and has no own plugin. With an own plugin, such as Groq, Mistral, vLLM, llama.cpp, LiteLLM or LocalAI, the address, the models and the prices are known already.

## Connect

| Field | Value |
|---|---|
| Address | The address from the documentation of the service, for example `https://api.example.com/v1`. `/v1` is added when there is no path |
| API key | When the service asks for one |
| Model | Only when the service has no list of models |

The model has to support tools, and a context of 16,000 tokens or more.

## Settings

| Setting | What |
|---|---|
| Monthly limit | In US dollars. The assistant stops until the next month when it is reached |
| Paid service | Turn it off for a server at home, so nothing counts as costs |

## Tests

`pnpm exec vitest run openai-compatible/` in `plugins`.
