# Microsoft Teams

Sends alerts to a channel or chat in Microsoft Teams.

## Connect

Microsoft ended the old incoming webhooks in May 2026. Messages now go through a workflow: select *More options* next to a channel, *Workflows*, and the template for webhook alerts. Choose the variant for alerts from anyone, because the others need a Microsoft account.

There is no way to check the address without sending, so send a test message after connecting.

## Messages

- A card with a colored box for each issue and a button that opens the page about it.
- At most 15 issues and 28 KB in one message. The rest is counted.
- Workflows cannot change a message, so the end of an issue is a new message.
- A workflow belongs to the person who made it, and stops when that account is removed.

## Tested

`test/plugin.test.ts` uses answers from the official description. Nothing was sent to a real account.

## Missing

The card was not seen in a real team.
