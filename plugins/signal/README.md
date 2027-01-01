# Signal

Sends alerts through [signal-cli-rest-api](https://github.com/bbernhard/signal-cli-rest-api).

## Connect

Signal has no official way for programs. This server links to a phone as another device. Everybody who can reach its address can send and read as that account, so never open it to the internet.

`Recipients` takes phone numbers with a country code and group IDs (`group.…`, from `/v1/groups/<number>`), with a comma between them. Messages to the own number arrive under *Note to Self*.

## Messages

- When an issue is over, the old message is changed. Signal allows that for 24 hours, after that a new message follows.
- Signal has no silent messages and no buttons. The address is in the text.

## Tested

`test/plugin.test.ts` uses answers from the official description. Nothing was sent to a real account. The API needs a phone number, so no real server was used.
