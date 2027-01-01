# Widgets and pages

Most plugins do not need to bring a widget.

## Widgets that fill themselves

A widget of the site belongs to a function, not to a product. "Active streams" shows every `stream`, no matter which plugin gives it. A plugin that gives a kind fills all widgets that read it. They appear in its window under **Widgets** as soon as it is connected.

So first look which [kind](kinds.md) fits. A wrong kind to get a nice widget does not help anybody: the alerts, the history and the buttons would be wrong too.

## A recipe

For everything else a plugin brings a recipe: what to read and how to show it. There is no code for drawing, so every widget fits the site.

```ts part
provides: { sensor, adblock, volume },
widgets: [
  {
    id: 'water',
    what: 'Temperature of the water, with the past day',
    title: 'Pool',
    reads: 'sensor.value',
    shows: ['number', 'line'],
    filter: 'name is Pool',
    size: 'small',
  },
  {
    id: 'full',
    what: 'Volumes that are nearly full',
    title: 'Nearly full',
    reads: 'volume.used.share',
    shows: ['list'],
    filter: 'used > 80%',
    sort: 'highest',
    size: 'medium',
  },
],
```

| Part | What |
|---|---|
| `id`, `what` | A name for it, and the line in the list of widgets |
| `title` | At most 13 letters on a small widget, 24 on others |
| `reads` | A field, see below |
| `shows` | 1 to 3 parts: `number`, `line`, `bars`, `graph`, `meter`, `list`, `button`. One chart at most |
| `filter` | Which items count |
| `sort` | `highest`, `lowest` or `newest`. The first item is the one that `number` shows |
| `total` | `sum` or `mean` of all items instead of the first one |
| `period` | How far a chart goes back, such as `7d`. One day when left out |
| `size` | `small`, `medium` or `large`. A list needs medium or large |
| `action` | The action for `button` |

### What to read

`kind.field` reads a field. `kind.count` is the number of items.

| Reads | Shows |
|---|---|
| `app.count` | The number of apps |
| `machine.cpu` | The current value |
| `event.at` | How long ago it was |
| `adblock.queries` | The growth of a counter in the period |
| `volume.used.share` | Used in percent of the size |
| `volume.used.left` | What is free |
| `volume.used.full` | The time until it is full |
| `volume.used.growth` | The growth per day |
| `machine.cpu.mean`, `.high`, `.low` | Over the period |
| `machine.power.cost` | The cost per month |

`share` and `left` need a field with `of`. The ones over time need a field with `history`. `pnpm plugin check` tells when a recipe does not work.

Some kinds have a field that is called `count`, such as `issue`. Then `issue.count` reads that field. Read another one, such as `issue.since`.

### Filters

| Filter | Keeps |
|---|---|
| `state is down` | One value. `state is down or starting` for several |
| `state is not running` | Everything else |
| `used > 80%` | Percent of the size, for a field with `of` |
| `memory > 2 GB` | Units may be used |
| `lastAt older than 7d` | Times: `older than`, `newer than`, `within` |
| `problem is empty` | Items without a value |
| `name has photo` | A part of a text |
| `state is running and cpu > 50%` | Several conditions. All have to be true |

## Pages

A plugin can propose a page. The setup offers it when there are enough widgets to fill it.

```ts part
pages: [
  {
    name: 'Pool',
    icon: 'temp',
    first: 'example:water internet',
    large: 'jobs+',
    more: 'sensor app-@busy*4 logs',
  },
],
widgets: [
  {
    id: 'water',
    what: 'Temperature of the water',
    title: 'Pool',
    reads: 'sensor.value',
    shows: ['number'],
    size: 'small',
  },
],
```

The names are the ids of widgets with spaces between them. A widget of a plugin is `plugin:widget`. A `-` behind it makes it small and a `+` makes it large. `@busy*4` takes the four busiest. Widgets that nothing can fill are left out.
