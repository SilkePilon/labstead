# Discord

Sends alerts to a Discord channel.

## Connect

Create a webhook under *Edit Channel*, *Integrations*, and paste its address. The address is the key: who has it can write in the channel. The site stores it encrypted.

## Messages

- One colored box for each issue, and a button that opens the page about it.
- When an issue is over, the old message turns green. When that is not possible, a new message without a sound follows.
- At most 10 issues and 6,000 characters in one message. The rest is counted.
- Names never mention anybody, also when they contain `@everyone`.

## Tested

`test/plugin.test.ts` uses answers from the official description. Nothing was sent to a real account.

## Missing

The button follows the description of Discord, but was not seen in a real channel. Webhooks of forum channels need a thread and do not work.
