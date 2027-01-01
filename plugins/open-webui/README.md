# Open WebUI

State, version, models and users of [Open WebUI](https://docs.openwebui.com).

## Connect

| Field | Value |
|---|---|
| Address | The address of Open WebUI, for example `http://192.0.2.10:3000` |
| API key | From Settings, Account. An admin has to turn on API keys first, in the Admin Panel under Settings, Authentication |

A key can do everything its account can. The number of users needs the key of an admin. With the key of a normal user only the version and its models are shown.

To limit the key, turn on *API Key Endpoint Restrictions* on the same page and allow `/api/models`, `/api/usage` and `/api/v1/users`.

## Use its models for the assistant

Every model in Open WebUI can answer questions for the assistant, as soon as the assistant is on. Nothing else has to be connected. To limit the key, also allow `/api/v1/chat/completions`.

Tools are passed on, but Open WebUI does not say which models can use them. Models at home are free. For others the price is not known, so $5 per million tokens in and $25 out are counted as not exact, and the setting *Monthly limit* stops the assistant at an amount.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| App: state and version | 1 minute | 1, without a key |
| Statistics: users, models, active users, users waiting for approval | 10 minutes | 4 |

Names, email addresses and chats are never kept. Open WebUI sends a page of users with the count, and only the count is used. It changes nothing.

## Tested with

Open WebUI 0.14.3 in a container, on 2027-01-01, with the key of an admin and a made-up model server. Its chat was tried with and without tools. The rights of a normal user were tried with a sign-in, because that account could not make a key.

Source: [API](https://docs.openwebui.com/reference/api/).
