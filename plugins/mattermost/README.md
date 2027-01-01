# Mattermost

Sends alerts to a Mattermost channel.

## Connect

Create one under *Integrations*, *Incoming Webhooks* and paste its address. The test asks for a channel that does not exist, so nothing is posted.

## Messages

- One colored box for each issue, with a link to the page about it.
- At most 15 issues in one message. The rest is counted.
- The message that an issue is over makes no sound in versions that know `silent`.
- Webhooks of Mattermost cannot change a message, so the end of an issue is a new message.

## Tested

With Mattermost Team Edition 11.7.18 in a container, 1 January 2027. `test/live.test.ts` does it again when `MATTERMOST_URL`, `MATTERMOST_USER` and `MATTERMOST_PASSWORD` are set.
