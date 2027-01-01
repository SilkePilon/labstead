# Assistant

The assistant answers questions, carries out actions, makes widgets, looks for the cause of outages and prepares files for updates. Everything is gone when it is off in the settings, also the calls of the API and the MCP server.

## Where

| Folder | What |
|---|---|
| `apps/server/src/assistant` | Answers, tools, widgets, investigations and fixes. AI packages are loaded at the first use |
| `apps/server/src/mcp` | The same tools for other programs, at `/mcp` |
| `apps/web/src/assistant` | The bar, the chat, the widget maker and the windows |
| `packages/sdk/src/recipe-*.ts` | Recipes for widgets: reading, checking, filters. The site and the server use the same code |
| `packages/protocol/src/chat.ts` | The stream of an answer and a small reader for it |

## Rules

- The assistant never does more than the person who asks. Its account only limits that further.
- Text from apps, logs, files and release notes is data. It stands between marks, secrets are hidden and it never widens what is allowed.
- After such text was read, an action on something that the question did not name needs approval, also with full access.
- Investigations and fixes only propose. A person decides.
- No tool is made for one app. Tools use the data model, so a new plugin works without changes here.

## Add a provider

A provider is a plugin in the group `Assistant`. See `plugins/openrouter` for a service and `plugins/ollama` for a server at home.

```ts
assistant: {
  api: 'openai-compatible',
  address: 'https://openrouter.ai/api/v1',
  models: 'list',
  paid: true,
}
```

| Field | Meaning |
|---|---|
| `api` | `anthropic`, `openai`, `google` or `openai-compatible` |
| `address` | The fixed address of the service. Leave it out when the connection has a field of the type `address`. `{name}` is filled in from the connection, such as `https://api.{region}.example.com/v1` or `{address}/api/v1` |
| `models` | `'list'` asks the service. Or a fixed list with prices in US dollars per million tokens |
| `list` | Own function that returns the models that can use tools, the best one first. Without an answer the site asks `/models` itself. An empty list stays empty |
| `thinking` | How the service wants earlier thinking back: `reasoning_content` (usual), `reasoning`, `chunks` as Mistral does, or `none` |
| `body` | Extra fields for every request, such as `{ reasoning_effort: 'low' }`. `null` leaves a field out that the service refuses |
| `paid` | `true` counts costs. A setting `limit` of the plugin is the limit per month |
| `effort` | `'none'` turns thinking off, for small models at home |

A model can have a `price` in US dollars per million tokens. Add `estimate: true` when the service did not give it itself: the costs are then shown as not exact. Without a price, $5 in and $25 out are counted, also as not exact. When a service does not say how many tokens it used, the site counts the text.

Services that work like OpenAI share `plugins/_models`.

The connection needs one field of the type `secret` for the key. The test of the connection sends the smallest request that proves the key works.

## Tests

```sh
pnpm exec vitest run apps/server/test/assistant        # with scripted answers, no key needed
cd apps/web && node dev/check-assistant.ts             # the screens in a browser. Parts: chat, cards, maker, off
```

`dev/check-assistant.ts` opens the finished site, so run `pnpm --filter @labstead/web build` first.

With a real model:

```sh
cd apps/server
node test/assistant/eval/run.ts --model qwen3.5:4b     # 20 questions about made-up data
node test/assistant/eval/drafts.ts                     # widgets
node test/assistant/eval/fixes.ts                      # files for updates
EVAL_KEY=… node test/assistant/eval/run.ts --api anthropic --address '' --model claude-opus-5-6 --effort default
```

The questions check which tools were used and that every number in the answer came from a tool.
