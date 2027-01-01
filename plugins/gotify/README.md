# Gotify

Sends alerts to the Gotify app and its web page.

## Connect

Create an application under *Apps* in Gotify and copy its token. The token of a client does not work. An app token can only send.

## Messages

- An outage has priority 8, a warning 5, and the message that it is over 0, which makes no sound.
- A tap on the notification opens the page about the issue.
- Gotify cannot change a message with an app token, so the end of an issue is a new message.

## Tested

With Gotify 3.2.0 in a container, 1 January 2027. `test/live.test.ts` does it again when `GOTIFY_URL` and `GOTIFY_PASSWORD` are set.
