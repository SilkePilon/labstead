# Assistant and agents

The assistant is optional. Without it, nothing else changes. Turn it off in the settings under **General**, and every AI part disappears from the site.

## Connect a model

Open **Plugins** and choose a provider:

| Provider | Needs |
|---|---|
| Claude, OpenAI, Gemini, Mistral, DeepSeek, Grok, Kimi, MiniMax, Qwen, Z.ai, Cohere | An API key of the maker. A subscription for a chat app is not an API key |
| OpenRouter, Groq, Perplexity, Hugging Face, Together AI, NVIDIA, Cerebras, Fireworks AI | An API key, for models of several makers |
| Azure OpenAI, Amazon Bedrock | A key of the own account in that cloud |
| Ollama, LM Studio, llama.cpp, LocalAI, vLLM, Jan, KoboldCpp | The address. Nothing leaves the network |
| Open WebUI, LiteLLM | The address and a key. Where questions go depends on the models behind it |
| Custom model | The address of any other server with the API of OpenAI |

What is asked, and the data that is needed for the answer, goes to the chosen provider. Values of secrets are hidden. Logs can still hold personal data.

Only models that can use tools are offered, as far as the service tells. The first choice is a strong and recent model at a fair price. Another one can be chosen in the chat.

Small local models make more mistakes. Ollama, llama.cpp and LocalAI were tested with a real model. The paid services were not tested with a real key yet.

## What it does

- Answers questions about the homelab, in the bar under the title.
- Starts actions, such as a restart.
- Makes a widget from a description, under **Create with AI** in the shelf.
- Looks for the cause of an outage, at most 5 times a day, when **Investigate outages** is on in the window of the **Assistant** widget.
- Prepares changed files for an update with breaking changes. Somebody reviews them before anything is written.

## What it may do

| Mode | Meaning |
|---|---|
| Read only | Reads status and logs |
| Require approval | Prepares changes and waits for a click |
| Full access | Changes by itself. Deleting data, terminals and secrets still need approval |

The assistant never does more than the person who asks. Change single permissions in [Users and access](access.md#levels).

Text in logs and release notes can try to give orders to a model. After such text was read, an action on something else always needs approval.

## Costs

Providers with a price have a limit per month in the settings of their plugin. Some services give their prices, for others a table with prices of a fixed date is used, and for an unknown model a high price is counted. `monthly_limit` in [homelab.yaml](configuration.md#general) limits all of them together. When a limit is reached, the assistant stops until the next month.

## Coding agents

Claude Code, Codex and other programs can use the same tools through MCP. See [Agents](access.md#agents).
