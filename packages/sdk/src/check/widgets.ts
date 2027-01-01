import type { FieldInfo } from '../fields.ts';
import { parseFilter } from '../filter.ts';
import type { Kind } from '../kind.ts';
import type { Plugin, PluginWidget } from '../plugin.ts';
import { type Show, shows, sizes } from '../recipe.ts';
import { sourceOf } from '../recipe-read.ts';
import { either, type Report } from './problem.ts';
import { checkWords } from './words.ts';

const charts = new Set<Show>(['line', 'bars', 'graph']);

export function checkWidget(report: Report, widget: PluginWidget, plugin: Plugin, kinds: Map<string, Kind>): void {
  const where = `widgets.${widget.id}`;
  checkWords(report, `${where}.title`, widget.title, { max: widget.size === 'small' ? 13 : 24 });
  checkWords(report, `${where}.what`, widget.what, { max: 80 });
  const source = sourceOf(widget.reads ?? '', (id) => kinds.get(id), widget.period);
  if (typeof source === 'string')
    report.error(where, source, 'The list of kinds and fields is in docs/plugins/kinds.md');
  else {
    const kind = kinds.get(source.kind)!;
    const filter = parseFilter(widget.filter, kind, source.value as FieldInfo);
    if (!filter.ok) report.error(where, `The filter is wrong. ${filter.fault}`);
    if (source.field === 'count' && source.way !== 'count') {
      const text = `${widget.reads} reads the field count of ${kind.name}, not the number of ${kind.plural.toLowerCase()}`;
      report.warn(where, text, 'Read another field when the number of items is meant');
    }
  }
  if (!sizes.includes(widget.size)) report.error(where, `There is no size "${widget.size}"`, either(sizes));
  const parts = widget.shows ?? [];
  const unknown = parts.filter((part) => !shows.includes(part));
  if (unknown.length > 0) report.error(where, `There is no part "${unknown.join(', ')}"`, either(shows));
  if (parts.length < 1 || parts.length > 3) report.error(where, `The widget has ${parts.length} parts`, 'Use 1 to 3');
  if (parts.filter((part) => charts.has(part)).length > 1) report.error(where, 'The widget has two charts', 'Use one');
  if (parts.includes('list') && widget.size === 'small') report.error(where, 'A list does not fit in a small widget');
  if (parts.length === 1 && parts[0] === 'number' && widget.size === 'large')
    report.error(where, 'A number does not need a large widget');
  if (parts.includes('button') && widget.action === undefined) report.error(where, 'The button has no action');
  if (widget.action !== undefined && !(widget.action in (plugin.actions ?? {}))) {
    report.error(where, `There is no action "${widget.action}"`, either(Object.keys(plugin.actions ?? {})));
  }
}
