# Contributing

Thank you for considering contributing to Labstead.

## Reporting bugs

Test the latest version first. Then [open an issue](https://github.com/SilkePilon/labstead/issues/new/choose) with the version, the steps to reproduce the bug, what you expected and what you got. Remove addresses, names and keys from logs.

Security problems go through a [private report](SECURITY.md), not an issue.

## Requesting features

Describe your use case in [an issue](https://github.com/SilkePilon/labstead/issues/new/choose) before you write code. Once we agree on the feature and how it should work, you're welcome to open a pull request.

## Adding a plugin

A plugin for a service you use is the best way to start, and needs no issue first. Say in the pull request which version of the service you tested with.

## Running it

You need Node 26 and [pnpm](https://pnpm.io/installation).

```sh
pnpm install
pnpm dev --demo
```

This starts the server and the site with a made-up home, and prints the address. `pnpm dev --help` shows the options.

## Opening pull requests

- Bug fixes need an issue, and features need an agreed-upon request. Link it in the pull request.
- Keep the change to one problem, and add tests.
- Say in your own words what the change is for and what it does.

## AI-assisted contributions

You're welcome to use AI tools to explore the codebase, draft changes, and write tests. You are still responsible for everything you submit.

- Don't mass-submit low-quality pull requests. We treat that as spam and may close them and block the account.

Coding agents should read rules from [AGENTS.md](AGENTS.md).
