# Slack

Sends alerts to a Slack channel.

## Connect

Create an app at `api.slack.com/apps`, turn on *Incoming Webhooks* and add one to a channel. The address is the key, and the site stores it encrypted. The test sends an empty request, which Slack refuses with `no_text` when the address is right. So nothing appears in the channel.

## Messages

- One colored line for each issue, and a button that opens the page about it.
- At most 15 issues in one message. The rest is counted.
- Webhooks of Slack cannot change a message, so the end of an issue is a new message.

## Tested

`test/plugin.test.ts` uses answers from the official description. Nothing was sent to a real account.

## Missing

The button and the colored lines follow the description of Slack, but were not seen in a real channel.
