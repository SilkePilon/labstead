# Publishing

There are three places for a plugin:

| Place | Trust |
|---|---|
| This repository | Checked by us, and part of the site |
| An address of your own | Not checked. Everybody decides for themselves |
| Only at home | A file or folder on the server |

## Use an own plugin

Open **Account and settings**, then **Plugins** and **Custom**, and enter one of these:

| Enter | What it is |
|---|---|
| `https://example.com/pool.yaml` | A plugin of one file |
| `https://example.com/pool.json` | A built plugin |
| `https://github.com/alex/pool` | A repository with `plugin.yaml` or `plugin.json` in its main folder |
| `/data/pool` | A folder on the server, or a file |

Use the address of a repository that everybody can read, or one the server has an SSH key for.

A plugin with code has to be built first, because the site has no tools to do that:

```sh
pnpm plugin build my-service --from own --out dist/own
```

Put `dist/own/my-service.json` in the repository as `plugin.json`.

### What an own plugin may do

It runs in the same sealed box as every plugin. At first it can only read:

- All its actions are blocked, and so are terminals, files, commands, settings of apps and updates. Allow them under **Permissions**, one by one.
- It can only talk to the address of its connection and the hosts it names.
- It cannot read files outside its own folder while it is built.
- A new version that asks for more waits for approval.

The site looks for a new version of an own plugin once a day.

Its id must not be the id of a plugin that comes with the site.

## Add it to this repository

Then it comes with the site for everybody.

1. Put it in `plugins/<id>/`, with a README and tests.
2. Run the checks:

```sh
pnpm plugin check my-service --links
pnpm exec vitest run plugins/my-service
pnpm typecheck
pnpm lint
```

3. Open a pull request. Say which version of the service was used, and add a screenshot.

### What `check` looks at

- Texts: short, in sentence case, without "you", and without a full stop after labels.
- Logos, icons, kinds and fields that exist.
- A permission that fits what the action does.
- Hosts in `reach` that the code really uses.
- A guide of 2 to 4 steps for every key, with a link to the official documentation.
- A README, and tests.
- Nothing in the fixtures that looks like a real address or key.
- The size. Above 150 KB it asks why.

### What a person looks at

- Does it work with the real service, and with a wrong key?
- Does it ask for the smallest key that is enough?
- Does it use a shared kind where there is one?
- Is the API public and documented? A plugin that reads the pages of a website breaks with the next design.
- Is the code easy to follow?

## README

Keep it short: what it shows, which versions work, which key it needs and why, and what it may change. `pnpm plugin new` makes one to start from.

## Programs that are nearly the same

Sonarr, Radarr and Lidarr have almost the same API. Put what they share in a folder that starts with `_`, next to the plugins:

```text
plugins/
  _arr/
    define.ts
    queue.ts
  radarr/
    plugin.ts
    README.md
    test/
  sonarr/
    plugin.ts
    README.md
    test/
```

Each plugin stays its own, with its own name, logo, guide and tests. Its `plugin.ts` only says what is different and imports the rest with `import { ... } from '../_arr/define.ts'`. The folder is not a plugin, and it is bundled into each one.

Do this when the API is really the same, not when two services are only similar. Everything in the folder has to work for all of them, so a change there needs the tests of all.

This works in this repository only. An own plugin cannot import from outside its folder.
