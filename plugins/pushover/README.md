# Pushover

Sends alerts to the Pushover app.

## Connect

The user key is at the top of the page after signing in to Pushover. The API token belongs to an application that is created at the bottom of the same page. `Device` limits the messages to one device.

## Messages

- An outage has priority 1, which also sounds during the quiet hours of Pushover. The message that it is over has priority -1 and makes no sound.
- A message has at most 1,024 characters. Pushover allows 10,000 messages a month.
- The emergency priority, which repeats until somebody confirms, is not used.

## Tested

`test/plugin.test.ts` uses answers from the official description. Nothing was sent to a real account.

## Missing

Messages cannot be changed afterwards.
