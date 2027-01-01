# ntfy

Sends alerts to the ntfy app on phones and computers, through ntfy.sh or an own server.

## Connect

| Field | Value |
|---|---|
| Server | `https://ntfy.sh`, or the address of an own server |
| Topic | A long name that nobody can guess |
| Access token | Only for a topic that is protected on the server |

**The topic name works as a password.** Without a token, anyone who knows it can read the messages and send new ones. The site stores it encrypted like a password.

## Messages

- An outage has priority 4, a warning 3, and the message that it is over 2, which makes no sound. Urgent messages have priority 5.
- Since ntfy 2.16 the message that an issue is over replaces the old one on the phone.
- A message has at most 4,000 bytes. ntfy turns longer ones into a file.
- ntfy.sh allows 250 messages a day.

## Tested

With ntfy 2.41.0 in a container, 1 January 2027. `test/live.test.ts` does it again when `NTFY_URL` is set.
