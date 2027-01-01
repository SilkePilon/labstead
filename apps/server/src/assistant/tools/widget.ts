import { z } from 'zod';
import { needItem } from './read.ts';
import { oneLine } from './text.ts';
import { Refusal, skill } from './types.ts';

const names = { '1x1': 'small', '2x1': 'medium', '2x2': 'large' } as const;
const MOST = 3;
const placed = new WeakMap<AbortSignal, number>();
export const showWidget = skill({
  name: 'show_widget',
  title: 'Show a widget',
  what: ({ widgets }) =>
    [
      'Places a live widget next to the answer, the same one as on the pages. Use it once or twice when a widget shows the numbers of the answer. Widgets:',
      ...widgets.map(
        ({ kind, name, what, sizes, source }) =>
          `- ${oneLine(kind, 80)}: ${oneLine(name, 40)}. ${oneLine(what, 100)}. ${sizes.map((size) => names[size]).join(', ')}${source ? `. Needs the id of a ${oneLine(source, 40)}` : ''}`,
      ),
    ].join('\n'),
  input: z.object({
    widget: z.string().max(80),
    id: z.string().max(200).optional().describe('The item, for widgets that need one'),
    size: z.enum(['small', 'medium', 'large']).optional(),
  }),
  offered: ({ from, widgets }) => from === 'chat' && widgets.length > 0,
  step: () => ({ icon: 'apps', busy: 'Adding a widget…', done: 'Added a widget' }),
  run({ widget, id, size }, { widgets, sight, show, signal }) {
    const offer =
      widgets.find((one) => one.kind === widget) ??
      widgets.find((one) => one.name.toLowerCase() === widget.toLowerCase());
    if (!offer) throw new Refusal(`There is no widget "${oneLine(widget, 60)}". Continue without a widget`);
    const count = placed.get(signal) ?? 0;
    if (count >= MOST) throw new Refusal(`An answer has ${MOST} widgets at most`);
    if (offer.source && !id) throw new Refusal(`${offer.kind} needs the id of a ${offer.source}`);
    const source = offer.source ? (sight.kindOf(offer.source) ? needItem(sight, offer.source, id!).id : id) : undefined;
    const wanted = offer.sizes.find((one) => names[one] === size);
    const real = wanted ?? offer.sizes.find((one) => one === '2x1') ?? offer.sizes[0]!;
    placed.set(signal, count + 1);
    show({ type: 'widget', kind: offer.kind, size: real, ...(source ? { source } : {}) });
    return {
      text: `The ${names[real]} widget ${offer.name} is next to the answer. Only the user sees it: read its numbers with another tool before writing about them.`,
      done: `Added the widget ${offer.name}`,
    };
  },
});
