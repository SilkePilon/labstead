import type { ImportedRule } from '@labstead/sdk';
import { Draft, given } from '../build.ts';
import { isRow, type Row, readJson, wordOf } from '../read/text.ts';
import type { Container, Inputs, Tool } from '../types.ts';
import { addService } from './homepage-service.ts';

const isOn = (value: string | undefined) => value?.trim().toLowerCase() === 'true';
const isOff = (value: string | undefined) => value?.trim().toLowerCase() === 'false';

function unfold(labels: Record<string, string>, prefix: string): Row {
  const root: Row = {};
  for (const [label, value] of Object.entries(labels)) {
    if (!label.startsWith(prefix) || label.startsWith(`${prefix}instance.`)) continue;
    const keys = label
      .slice(prefix.length)
      .split(/[.[\]]+/)
      .filter(Boolean);
    if (keys.some((key) => key === '__proto__' || key === 'constructor')) continue;
    let at: Row = root;
    for (const key of keys.slice(0, -1)) at = (at[key] = isRow(at[key]) ? at[key] : {}) as Row;
    const last = keys.at(-1);
    if (last) at[last] = value;
  }
  if (isRow(root.widgets)) root.widgets = Object.values(root.widgets);
  return root;
}

const watchtower = 'com.centurylinklabs.watchtower.';
function ruleOf({ name, labels }: Container): ImportedRule | undefined {
  const tower = (key: string) => labels[watchtower + key];
  if (isOff(labels[`${watchtower}enable`]) || isOn(tower('no-pull'))) return { container: name, how: 'off' };
  if (isOn(tower('monitor-only'))) return { container: name, how: 'manual' };
  if (isOff(labels['wud.watch'])) return { container: name, how: 'off' };
  const trigger = labels['wud.trigger.include'];
  if (trigger?.split(',').some((one) => /^docker(compose)?\./.test(one.trim())))
    return { container: name, how: 'auto', pin: /:(minor|patch)/.test(trigger) };
  if (labels['wud.trigger.exclude']) return { container: name, how: 'manual' };
  if (isOn(labels[`${watchtower}enable`])) return { container: name, how: 'auto' };
  if (isOn(labels['diun.enable']) || isOn(labels['wud.watch'])) return { container: name, how: 'manual' };
  if (isOff(labels['diun.enable'])) return { container: name, how: 'off' };
  return undefined;
}

const fill = (labels: Record<string, string>, variables: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(labels).map(([name, value]) => [
      name,
      value.replace(/\{\{(HOMEPAGE_VAR_\w+)\}\}/g, (all, key: string) => variables[key] ?? all),
    ]),
  );

export function readLabels({ containers = [], variables }: Pick<Inputs, 'containers' | 'variables'>) {
  const draft = new Draft();
  for (const container of containers) {
    const service = unfold(fill(container.labels, variables), 'homepage.');
    const name = wordOf(service.name);
    if (name && wordOf(service.group)) {
      addService(draft, name, { ...service, container: container.name }, wordOf(service.group)!, undefined);
    } else {
      const shown = unfold(container.labels, 'glance.');
      if (wordOf(shown.name) || wordOf(shown.url))
        addService(
          draft,
          wordOf(shown.name) ?? container.name,
          { href: shown.url, icon: shown.icon, description: shown.description, container: container.name },
          wordOf(shown.category) ?? '',
          undefined,
        );
    }
    const rule = ruleOf(container);
    if (rule) draft.rules.push(given(rule));
  }
  return draft.done();
}

export const labels: Tool = {
  id: 'labels',
  name: 'Container labels',
  logo: 'docker',
  about: 'Names, keys and update rules from labels',
  images: [],
  files: [],
  upload: [{ name: 'inspect.json', what: 'Output of docker inspect', paths: [] }],
  read(inputs) {
    const raw = inputs.files['inspect.json'];
    if (!raw) return readLabels(inputs);
    const list = readJson(new TextDecoder().decode(raw), 'inspect.json');
    const containers = (Array.isArray(list) ? list.filter(isRow) : []).map((row) => ({
      name: String(row.Name ?? '').replace(/^\//, ''),
      labels: (isRow(row.Config) && isRow(row.Config.Labels) ? row.Config.Labels : {}) as Record<string, string>,
      variables: {},
    }));
    return readLabels({ containers, variables: inputs.variables });
  },
};
