# Matrix

Sends alerts to a Matrix room.

## Connect

Use an account of its own, because a token of Matrix gives access to everything of the account. Invite it to a room without encryption. The site joins the room by itself.

The token is under *All settings*, *Help & About* in Element. Signing out ends it, so only close the window.

## Messages

- When an issue is over, the old message is changed.
- At most 15 issues in one message. The rest is counted.
- The message that an issue is over is a notice, which most apps show without a sound.

## Tested

With Synapse 1.167.1 in a container, 1 January 2027. `test/live.test.ts` does it again when `MATRIX_URL`, `MATRIX_USER` and `MATRIX_PASSWORD` are set.

## Missing

Encrypted rooms. The site refuses them, because the messages would be readable in a room that promises more.
