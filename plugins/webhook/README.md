# Webhook

Sends alerts as a web request to any address, such as n8n or Node-RED.

## Connect

| Field | Value |
|---|---|
| Address | Where the request goes. Stored encrypted |
| Method | `POST`, `PUT` or `GET` |
| Body | Empty, or a template |
| Authorization | The value of that header, when the program asks for one |

The test sends a `HEAD` request, which should not start anything.

## Messages

Without a body the request has JSON with `id`, `title`, `text`, `tone`, `link`, `time` and `parts`, the list of single issues. `tone` is `bad`, `look` or `ok`. The message that an issue is over has the same `id` as the first one.

In a template the names stand between braces:

| Template | Sent as |
|---|---|
| `{"message": "{title}: {text}"}` | JSON. Quotes inside a value are no problem |
| `title={title}&tone={tone}` | A form |
| `{title} {link}` | Plain text |

With `GET` the values are in the query.

## Tested

`test/plugin.test.ts`, with every kind of body.
