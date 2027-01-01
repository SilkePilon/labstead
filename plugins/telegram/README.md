# Telegram

Sends alerts through an own Telegram bot.

## Connect

1. Write `/newbot` to @BotFather and copy the token.
2. Open the new bot and select *Start*, or add it to a group and write there.
3. Enter the token. The site finds the chat by itself and shows its name.

Look at that name: the last chat that wrote to the bot gets the messages. It stays the same afterwards. Enter a chat ID to choose another one.

## Messages

- The color of the circle shows how serious it is, and a button opens the page about it.
- When an issue is over, the old message is changed. When that is not possible, a new message without a sound follows.
- At most 4,096 characters. Telegram allows one message a second in a chat and 20 a minute in a group. The site waits when Telegram asks for it.
- Telegram refuses buttons to some local addresses. The address is then in the text.

## Tested

`test/plugin.test.ts` uses answers from the official description. Nothing was sent to a real account.
