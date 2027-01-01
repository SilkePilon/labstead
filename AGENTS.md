# AGENTS.md

Instructions for AI coding agents working in this repository.

## Rules for everyone

AI tools are welcome for exploring the codebase, drafting changes, and writing tests. The person you're working for is responsible for the result.

- **Add tests** for bug fixes and new behavior, and run them before handing the change back.
- **Read the documentation of the service** before you write code that talks to it, and test against the real thing in a container when you can. Don't guess how an API works.
- **Nothing is made for one lab.** No names of products in the site or the server: a product belongs in a plugin, and a widget is a function such as "Ad blocking".
- **Our own plugins get no back door.** If a plugin needs something it can't do, add it to the SDK for everyone.
- **No comments in code.** Use clear names and small files.
- **No private data** in code, tests or examples: no real addresses, domains, keys or names. Use `home.example` and `192.0.2.0/24`.

## Rules for external contributors

These apply to external contributors working from a fork.

- **The person must understand and review everything** before it is submitted, including pull requests, issues, and discussions.
- **The person must understand and review the pull request description** and make sure it accurately describes the change.
- **Keep the change scoped** to the problem being solved. No drive-by refactors, formatting changes, or unrelated fixes.
- **Make sure there is an issue first.** Bug fixes need an open issue, and features need an [issue](https://github.com/SilkePilon/labstead/issues) where a maintainer agreed to them. If there is none, tell the person to open one before writing code. New plugins don't need one.
- **Don't mass-submit low-quality pull requests.** We treat that as spam and may close them and block the account.

## Where things are

| Path | What |
|---|---|
| `packages/sdk` | What a plugin is, and the shared kinds of data |
| `packages/protocol` | What the server and the site say to each other |
| `packages/sandbox` | The sealed box plugins run in |
| `packages/kit` | Build, try, check and test plugins |
| `apps/server` | The server |
| `apps/web` | The site |
| `plugins` | One folder per plugin |
| `lab` | A made-up homelab to test against |
| `deploy` | Image, compose files and Helm chart |

## Before handing the change back

Run these from the repository root and fix what fails:

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm plugin check
pnpm build
```

`pnpm dev --demo` starts the site with a made-up home.

## Pull request title

Titles follow `<type>(<scope>): <message>`, where type is `feat`, `fix`, `chore`, or `refactor`, the scope is optional, and the message starts lowercase. For example: `fix(server): keep history after a restart`.
