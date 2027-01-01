# Email

Sends alerts by email, through a provider or an own mail server.

## Connect

| Field | Value |
|---|---|
| Send to | One or more addresses |
| User name, password | Of the account that sends. Large providers need an app password |
| Server | `mail.example.com:587`. Known for Gmail, iCloud, Yahoo, Fastmail, GMX and mailbox.org |
| Sender | The user name when empty |

Port 465 uses TLS from the start. On other ports the connection switches to TLS with STARTTLS. A password is never sent without encryption. Without a port it is 587.

Outlook.com and Hotmail no longer accept passwords from programs, so they do not work.

## Messages

- Text and HTML, without pictures or anything loaded from outside.
- Messages about one issue form a conversation.
- An outage is marked as important.
- The test signs in and asks if the addresses are accepted, but sends nothing.

## Tested

With Postfix and Dovecot (docker-mailserver, ports 465 and 587) and with Mailpit (STARTTLS) in containers, 1 January 2027. `test/live.test.ts` does it again when `MAIL_SERVER`, `MAIL_USER`, `MAIL_PASSWORD` and `MAIL_TO` are set.

Sign-in works with PLAIN and LOGIN. LOGIN and the servers of the providers were not tested with a real account.

## Missing

OAuth, which Outlook.com needs.
