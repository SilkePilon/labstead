import { type FieldInfo, isMeasured, labelOf } from '@labstead/sdk';
import type { Who } from '../core.ts';
import type { Foundation } from '../foundation.ts';
import { product } from '../product.ts';

const units: Partial<Record<FieldInfo['type'], string>> = {
  percent: '_percent',
  bytes: '_bytes',
  rate: '_bytes_per_second',
  temperature: '_celsius',
  power: '_watts',
};
const snake = (name: string) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/\W/g, '_')
    .toLowerCase();
const escaped = (text: string) => text.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\n');

export const metricsText = (core: Foundation, who: Who): string => {
  const lines: string[] = [];
  for (const kind of core.items.kinds()) {
    const fields = Object.entries(kind.fields as Record<string, FieldInfo>).filter(
      ([, field]) => field.history && isMeasured(field),
    );
    if (!fields.length) continue;
    const items = core.items.all(kind.id).filter((item) => item.lost === undefined && core.access.sees(who.me, item));
    for (const [key, field] of fields) {
      const unit = units[field.type] ?? '';
      const base = snake(key);
      const name = `${product.id}_${snake(kind.id)}_${base}${base.endsWith(unit) ? '' : unit}`;
      const rows = items.flatMap((item) => {
        const value = (item as unknown as Record<string, unknown>)[key];
        if (typeof value !== 'number' || !Number.isFinite(value)) return [];
        const labels = Object.entries({ id: item.id, name: item.name, app: item.app, machine: item.machine })
          .filter(([, text]) => text)
          .map(([label, text]) => `${label}="${escaped(text!)}"`);
        return [`${name}{${labels.join(',')}} ${value}`];
      });
      if (rows.length)
        lines.push(`# HELP ${name} ${kind.name}: ${labelOf(key, field)}`, `# TYPE ${name} gauge`, ...rows);
    }
  }
  return `${lines.join('\n')}\n`;
};
