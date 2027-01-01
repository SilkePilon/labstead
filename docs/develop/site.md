# Site

The site is in `apps/web`. It is a Next.js app that is exported to plain files. Our server hands out those files and all data.

## Start

```sh
pnpm dev --demo
```

The demo has two homes. After `pnpm build`, `LABSTEAD_DEMO=1 pnpm start` shows the one with Docker and `LABSTEAD_DEMO=cluster pnpm start` the one with Kubernetes. It starts with a page for everything that this home has.

To work on the site without the server, use the small test server. It has two made-up homes.

```sh
cd apps/web
node dev/server.ts --home docker     # 2 machines, 19 apps
node dev/server.ts --home cluster    # 7 machines, 30 apps
pnpm dev                             # the site on port 7457
```

Useful options of the test server: `--port`, `--state login` or `--state claim`, `--empty` (nothing connected), `--still` (values do not change), `--delay 300` (slow answers). The password is `labstead-demo`, the name is `Alex`. `--state setup` starts in the setup, `--lab missing` has no Docker socket, `--lab calm` has no other updater, `--lab bare` has machines without readings until the plugin Machines is on, and `--plugins many` adds plugins in every state. The key `good-key` is accepted there. After `pnpm build` it also serves the finished site from `out/`.

`node dev/look.ts <folder> shot=home` takes a screenshot. It can click too: see the steps in the file.

## Check

```sh
pnpm exec vitest run --project web     # formatting, address, live data
pnpm --filter @labstead/web build
cd apps/web
node dev/check.ts windows              # also: pages, line, sign, wide, narrow, size,
                                       # logs, settings, pulls, files, shell, many, install
```

`pnpm browser` in the main folder runs all of them, two at a time, each with its own ports, and tries a failed part once more. `pnpm browser updates` or `pnpm browser site/windows` runs a few. It uses the site that was built last.

`node dev/check-setup.ts` checks the setup, the plugin windows and connecting apps, all in about a minute. Add a name for one part, such as `claim`, `keys` or `plugins`.

`node dev/check-updates.ts <part>` checks updates and git: `updates`, `rules`, `git`, `many`, `quiet`, `guest` and `log`. For looking at them, the test server takes `--updates many`, `one`, `none` or `other` (another updater is active), `--pace 0.5` for faster installs and `--lines 5000` for a package update with a long log.

`node dev/check-access.ts <part>` checks settings, accounts and sign-in: `settings`, `alerts`, `people`, `agents`, `own`, `enter`, `rights`, `below`, `wide` and `narrow`.

`node dev/check-house.ts <part>` checks media, smart home, network and sites: `actions`, `lights`, `windows`, `cards` and `states`. Its homes are `--home house`, `house-many` (200 of everything, long names), `house-one` (one item with few fields) and `house-none` (connected, nothing inside). `--may none` is an account without permissions.

`pnpm exec vitest run --root e2e/site` opens every window and every tab of both demos on five screens. It fails on a cut row, an empty strip, a top edge that moves and a text that is cut. `node e2e/site/run.ts --at http://127.0.0.1:7456 --screen phone plugin settings` checks a few windows of a site that runs, and `--shots <folder>` keeps pictures.

`dev/check.ts` opens the finished site in a browser against its own test server. Each part takes less than a minute and two can run at the same time. Set `CHROMIUM` to use a browser that is already on the PC.

Builds of several people get in each other's way. Set `DIST=.next-mine` for the build, the test server and the checks to use an own folder, and `PORT` for another port.

## Folders in `apps/web/src`

| Folder | What |
|---|---|
| `live/` | Everything that talks to the server |
| `format/` | Numbers, sizes, times and money as text |
| `state/` | What only the browser knows: open page, open windows, editing |
| `widgets/` | One folder per group, one file per widget |
| `open/` | Windows |
| `apps/` | The windows about apps: overview, logs, changes, settings, files, terminal, list, install |
| `board/` | The page with its widgets, and the bar at the bottom |
| `dither/` | The drawings |
| `ui/` | Buttons, tabs, fields, marks |
| `styles/` | CSS. The order in `app/layout.tsx` matters |

## Add a widget

1. Write the card in `widgets/<group>/<name>.tsx` with a default export:

```tsx
import { Meter } from '../../dither/charts';
import { useItems } from '../../live/hooks';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Foot } from '../parts';

export default function Batteries({ size }: FaceProps) {
  const { items, state } = useItems('ups');
  const first = items[0];
  return (
    <Face icon="battery" title="Batteries" aside={size === '1x1' ? undefined : items.length}>
      {first && <Big value={Math.round(first.charge)} unit="%" />}
      {first && <Meter value={first.charge / 100} className="bar" />}
      {first && <Foot left={first.name} />}
      {!first && state === 'ready' && <Empty>No batteries found</Empty>}
    </Face>
  );
}
```

2. Add a record to `widgets/<group>/index.ts`:

```ts
{ id: 'batteries', name: 'Batteries', what: 'Charge of every battery', icon: 'battery', group: 'Machines', sizes: sizes.SM, reads: ['ups'], Face: later(() => import('./batteries')), view: view('list', 'ups') }
```

`reads` names the kinds of data. The widget is offered when a connected plugin gives the first one. Loading, a missing connection and errors are handled around the card, so the card only draws its data and its empty state.

| Field | Meaning |
|---|---|
| `sizes` | `sizes.S`, `M`, `L`, `SM`, `ML` or `SML` |
| `styles` | Other looks to choose from. The chosen one arrives as `style` |
| `pick` | The card shows one item, for example `{ kind: 'machine' }`. Its id arrives as `source` |
| `warn` | `percent` or `heat`: a limit can be set, and `Big` turns amber above it |
| `shelf` | Size in the add panel |
| `when` | Extra condition for showing it at all |
| `view` | The window that opens |

A row in a card opens its own window with `opener(id)`: it gives `from` for the mark and `go` for the click. That way the window grows out of the row.

### On the first pages

The server proposes pages in `apps/server/src/discovery/pages`. `plans.ts` holds the order of the widgets of each page, `shelf.ts` says for each widget which items count (`counts`), how many a large card needs (`large`) and whether an empty kind is fine while a plugin is connected (`passes`). A widget without data is never proposed. Add new widgets to both files.

`layoutOf` in `packages/protocol/src/compose.ts` fills the rows that fit the screen without holes. A small home gets a narrower grid. Pages follow the home for one hour after the setup. Later, new widgets are only offered under "New" in the panel for adding widgets.

Show a name with `<Name>` from `ui/name.tsx`. It cuts long names without spaces in the middle.

## Add a window

1. Write it in `open/<Name>.tsx` with a default export. Use `Frame`, and take `id` and `tab` from the props:

```tsx
export default function Batteries({ id }: View) {
  return (
    <Frame lead={<Icon name="battery" size={18} />} title="Batteries">
      …
    </Frame>
  );
}
```

2. Add one line to `views` in `open/views.ts`: `batteries: entry(() => import('./Batteries'))`.
3. Do not give it a height. A window is as high as its content, up to the screen, and longer content scrolls. Pass `loading` to `Frame` while the data is on its way. Only a window that fills its room, such as a terminal, sets one in CSS: `.sheet-terminal { --h: 680px; }` with `overflow: hidden` on its body.

Open it with `openView({ name: 'batteries' }, from)` from a page and with `pushView({ name: 'batteries' })` inside another window. The address follows: `#home/batteries`. Call `keepPlace({ tab })` in an effect to keep the open tab in the address.

The name of a kind is also the name of a window. `{ name: 'volume', id: 'photos' }` opens the general window for a volume with its state, charts, facts, actions and related items. Add an entry with the name of the kind to replace it.

## Data

| Hook | Gives |
|---|---|
| `useItems('app')` | `{ state, items }` of a kind, always up to date |
| `useItem('app', id)` | `{ state, item }` |
| `useSeries(kind, id, field, 'day')` | `{ state, values, from, to }` with 140 values. `null` is a gap |
| `useSeriesOf(targets, period, points)` | The same for several at once, in one request |
| `useLiveField(kind, id, field, value)` | `{ now, feed }`. Give `feed` to `LiveGraph` |
| `useLiveValue(key, value, { past, mix })` | The same for a value that is calculated from several items |
| `useIssues()`, `useTasks()`, `useTask(id)` | Open issues and running work |
| `useDoc('settings')`, `useList('connections')` | Every other live topic |
| `useCall('apps.setup', { id })` | One answer, with `again()` |
| `run('boards.save', board)` | One call. Throws a `CallFault` with text for people |
| `useFormat()` | `bytes`, `memory`, `percent`, `ago`, `due`, `since`, `money`, `text(value, field)` and more |
| `useMay('pages')` | False when this account may not do it. Hide the button then |
| `useSources(items)` | Where items come from. Show the logo on a row only when `many` is true |
| `useGains(targets, 'today')` | How much counters rose today or in 24 hours, in total and per hour |
| `useOfferOf()(item, 'pause')` | The action when it exists for this item and is allowed, else undefined |

`state` is `loading`, `ready`, `none` (nothing gives this data) or `lost` (no connection, the last values stay).

Calculations that the server also needs are in `packages/sdk/src/derive.ts`. Use those.

### Things that are not seen

When every connection that sees a thing is lost, the item gets `lost`: the time since when nothing can see it. All other fields keep their last values, so `state` can still say "Online". `lost` goes away when one connection sees the thing again. Things that the server watches by itself, such as its own checks, never get it.

- A card or row shows such an item calm and grey, with "Not seen for 5 minutes" in place of its state. No amber, no red, no moving parts.
- A window keeps the last values, also grey, with the same line under the name. Actions are refused by the server, so leave the buttons out.
- Totals, averages and counts leave it out. Use `stillSeen(items)` from `packages/sdk/src/derive.ts`. `labTotals`, `obstacle`, `failover` and `readRecipe` do that already. `readRecipe` puts such rows last and gives them `lost`.
- The server opens one issue about the lost connection and none about the things behind it.

Do not confuse it with the `state: 'lost'` of a hook, which says that the browser has no connection to the server.

## Units

The data has one unit per type of field. Only `useFormat()` turns it into text, with the units of the settings.

| Field | Unit | On screen |
|---|---|---|
| `time` | Milliseconds since 1970 | 3 days ago, Tonight |
| `duration` | Milliseconds | 12 min |
| `bytes` | Bytes | 2.2 GiB for memory, 412 GB for the rest |
| `rate` | Bytes per second | 2.6 MB/s. `format.speed` writes bits: 38 Mb/s |
| `percent` | 0 to 100 | 42% |
| `temperature` | Degrees Celsius | 51°C or 124°F |
| `power`, `energy` | Watt, kilowatt hour | 62 W, 4.1 kWh |

## Addresses

The address after `#` is a page, a window, an id and a tab: `#home/app/immich/settings`. Without a page it opens on the first page, so links in notifications look like `#app/immich/settings`. The field `opens` of an issue has the same form without the `#`, for example `app/immich/settings`, `updates` or `needs`.

Slashes inside an id are written as `%2F`: `#home/terminal/part%2Fimmich-server`.

## Actions

`<ActionAct action={offer} on={item} />` runs an action and shows its progress, `actionsFor(item)` lists what the plugins offer for an item. For a call that is not an action: `<Act id="unique" label="Save" start={() => run(…)} />`. A button never says "Done" before the server does.

## Logs of tasks

`<Log task={id} log={log} busy={running} why={problem} />` from `updates/Log.tsx` is the closed row with the output of a task. A task, an update and a past update have `log` when there are lines. Without lines nothing is drawn, so it can always be there.

- `why` opens it at the line with that reason. Give it when the task failed.
- `busy` lets it follow the end. Without it the state of the task is used.
- `<LogOf kind="app" id={id} />` shows the newest task of an item, while it runs and for 10 minutes after.

The live topic only has the number of lines and the newest one. The lines come from the call `tasks.log`, after the last line that is known.

## Questions of plugins

The window for ad blocking shows the domains that were asked for most when a plugin for `adblock` has a question with `list: true` and the fields `domain` (text), `queries` (count) and `blocked` (flag). Nothing else is needed.

## Rules

- The site never names a product. A widget is a function, such as "Ad blocking".
- No made-up numbers. Missing data is `–` or an empty state.
- Ids come from the source, never from an index. Rows move and leave with an animation.
- Text never lies on a moving drawing.
- Loaded when needed: windows, panels and cards are separate files. Do not import them directly.
- Labels follow the same words everywhere: sentence case, a noun for a label, a verb for a button, "…" while something runs.
