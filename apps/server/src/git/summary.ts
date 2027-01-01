import type { ChangeType } from '../core.ts';
import type { FileLines, Line } from './lines.ts';

export interface Summary {
  type: ChangeType;
  icon: string;
  what: string;
  from?: string;
  to?: string;
}
interface Entry {
  key: string;
  value: string;
  parent: string;
  label?: string;
}
interface Found {
  icon: string;
  name: string;
  from?: string;
  to?: string;
  update?: boolean;
}

const unquote = (value: string) => value.replace(/^(['"])(.*)\1$/, '$2');
const withoutNote = (text: string) => (/^\s*#/.test(text) ? '' : text.replace(/\s+#.*$/, ''));
const indentOf = (text: string) => text.length - text.trimStart().length;
const isItem = (text: string) => /^\s*- /.test(text);
const keyOf = (text: string) => {
  const plain = withoutNote(text).trim().replace(/^-\s+/, '');
  const pair =
    /^("[^"]+"|'[^']+'|[\w./-]+)\s*(?::(?:\s+|$)|=)(.*)$/.exec(plain) ?? /^"?([A-Z_][\w]*)=(.*?)"?$/.exec(plain);
  return pair ? { key: unquote(pair[1]!), value: unquote(pair[2]!.trim()) } : undefined;
};

const entryAt = (lines: Line[], at: number): Entry | undefined => {
  const { side, text } = lines[at]!;
  const pair = keyOf(text);
  if (!pair) return undefined;
  const indent = indentOf(text.replace(/^(\s*)- /, '$1  '));
  let parent = '';
  let label: string | undefined;
  let inItem = !isItem(text);
  for (let i = at - 1; i >= 0; i--) {
    const line = lines[i]!;
    if ((line.side !== ' ' && line.side !== side) || !line.text.trim()) continue;
    const own = indentOf(line.text.replace(/^(\s*)- /, '$1  '));
    const before = keyOf(line.text);
    if (inItem && own === indent && before?.key === 'name') label ??= before.value;
    if (own === indent && isItem(line.text)) inItem = false;
    if (own < indent && before) {
      parent = before.key;
      break;
    }
  }
  return { ...pair, parent, label };
};

export const imageParts = (image: string) => {
  const [plain = '', digest] = image.split('@');
  const colon = plain.lastIndexOf(':');
  const tagged = colon > plain.lastIndexOf('/');
  const repo = tagged ? plain.slice(0, colon) : plain;
  return { repo, name: repo.split('/').at(-1)!, tag: tagged ? plain.slice(colon + 1) : undefined, digest };
};
export const versionOf = (image: string | undefined) => {
  if (!image) return undefined;
  const { tag, digest } = imageParts(image);
  return tag ?? digest?.replace(/^sha256:/, '').slice(0, 12);
};

const units: Record<string, string> = {
  k: 'KiB',
  m: 'MiB',
  g: 'GiB',
  t: 'TiB',
  ki: 'KiB',
  mi: 'MiB',
  gi: 'GiB',
  ti: 'TiB',
};
const size = (value: string) => {
  const [, amount, unit] = /^([\d.]+)\s*([KMGT]i?)b?$/i.exec(value) ?? [];
  return amount ? `${amount} ${units[unit!.toLowerCase()]}` : value;
};
const cores = (value: string) => {
  const amount = value.endsWith('m') ? Number(value.slice(0, -1)) / 1000 : Number(value);
  return Number.isFinite(amount) ? `${amount} ${amount === 1 ? 'core' : 'cores'}` : value;
};

const settings: { keys: RegExp; parent?: RegExp; icon: string; name: string; show?: (value: string) => string }[] = [
  {
    keys: /^(mem_reservation|memory)$/,
    parent: /^(requests|reservations)$/,
    icon: 'memory',
    name: 'Reserved memory',
    show: size,
  },
  { keys: /^mem_reservation$/, icon: 'memory', name: 'Reserved memory', show: size },
  { keys: /^(memory|mem_limit)$/, icon: 'memory', name: 'Memory', show: size },
  { keys: /^cpus?$/, parent: /^(requests|reservations)$/, icon: 'cpu', name: 'Reserved CPU', show: cores },
  { keys: /^(cpus?|cpu_count)$/, icon: 'cpu', name: 'CPU', show: cores },
  { keys: /^(replicas|replicaCount|scale)$/, icon: 'copy', name: 'Replicas', show: String },
  { keys: /^storage$/, icon: 'drive', name: 'Storage', show: size },
  {
    keys: /^(failureThreshold|successThreshold|periodSeconds|timeoutSeconds|initialDelaySeconds|retries|interval|start_period|livenessProbe|readinessProbe|startupProbe|healthcheck)$/,
    icon: 'activity',
    name: 'Health check',
  },
  { keys: /^ingressClassName$/, icon: 'globe', name: 'Exposure' },
  { keys: /^(restart|restartPolicy)$/, icon: 'restart', name: 'Restart' },
  { keys: /^(nodeSelector|nodeName|affinity|nodeAffinity|kubernetes\.io\/.+)$/, icon: 'server', name: 'Machines' },
];
const environment = /^(env|environment|data|stringData)$/;
const versions = /^(tag|targetRevision|semver|version|appVersion)$/;
const held = /^(image|ref|source|sources|spec|chart)$/;

const findOf = (old: Entry | undefined, now: Entry | undefined): Found => {
  const { key, parent, label } = (now ?? old)!;
  const shown = (show: (value: string) => string) => ({
    ...(old?.value ? { from: show(old.value) } : {}),
    ...(now?.value ? { to: show(now.value) } : {}),
  });
  if (key === 'image' && (now?.value || old?.value)) {
    const [before, after] = [old && imageParts(old.value), now && imageParts(now.value)];
    const { name } = (after ?? before)!;
    if (before && after && before.repo !== after.repo)
      return { icon: 'update', name: 'Image', from: before.name, to: after.name, update: true };
    const sameTag = before && after && before.tag === after.tag;
    const version = (entry: Entry | undefined) =>
      sameTag
        ? imageParts(entry!.value)
            .digest?.replace(/^sha256:/, '')
            .slice(0, 7)
        : versionOf(entry?.value);
    return { icon: 'update', name, from: version(old), to: version(now), update: true };
  }
  if (versions.test(key) && (held.test(parent) || key === 'targetRevision'))
    return { icon: 'update', name: parent === 'image' ? 'Image' : 'Chart', ...shown(String), update: true };
  const variable =
    label && /^(value|valueFrom|name|key|secretKeyRef|configMapKeyRef)$/.test(key)
      ? label
      : key === 'name' && environment.test(parent)
        ? (now ?? old)!.value
        : undefined;
  if (variable || environment.test(parent) || /^[A-Z][A-Z0-9]*_[A-Z0-9_]+$/.test(key))
    return { icon: 'code', name: variable ?? key, to: !old ? 'Added' : !now ? 'Removed' : 'Edited' };
  const known = settings.find((one) => one.keys.test(key) && (!one.parent || one.parent.test(parent)));
  if (known) return { icon: known.icon, name: known.name, ...(known.show ? shown(known.show) : {}) };
  return { icon: 'sliders', name: 'Configuration' };
};

const blocksOf = (lines: Line[]) => {
  const blocks: number[][] = [];
  lines.forEach(({ side }, at) => {
    if (side === ' ') return;
    const last = blocks.at(-1);
    if (last?.at(-1) === at - 1) last.push(at);
    else blocks.push([at]);
  });
  return blocks;
};

const foundIn = (lines: Line[]): Found[] =>
  blocksOf(lines).flatMap((block) => {
    const entries = block.flatMap((at) => {
      const entry = entryAt(lines, at);
      return entry ? [{ side: lines[at]!.side, entry }] : [];
    });
    const added = entries.filter(({ side }) => side === '+').map(({ entry }) => entry);
    const list: Found[] = [];
    for (const { side, entry } of entries) {
      if (side !== '-') continue;
      const at = added.findIndex(
        (one) => one.key === entry.key && one.parent === entry.parent && one.label === entry.label,
      );
      const now = at < 0 ? undefined : added.splice(at, 1)[0];
      if (now?.value !== entry.value || !now) list.push(findOf(entry, now));
    }
    return [...list, ...added.map((entry) => findOf(undefined, entry))];
  });

const MOST_NAMES = 4;
export const summarize = (files: FileLines[], app: string, title = ''): Summary => {
  if (files.length && files.every(({ created }) => created))
    return { type: 'install', icon: 'plus', what: 'Installation', to: app };
  if (files.length && files.every(({ removed }) => removed))
    return { type: 'remove', icon: 'trash', what: 'Removal', from: app };
  const unique = new Map<string, Found>();
  for (const found of files.flatMap(({ lines }) => foundIn(lines))) {
    const known = unique.get(found.name);
    if (!known) unique.set(found.name, { ...found });
    else if (found.icon === 'code' && found.to !== known.to) known.to = 'Edited';
    else known.to = found.to ?? known.to;
  }
  const list = [...unique.values()];
  const update = list.find(({ update }) => update);
  if (update) return { type: 'update', icon: 'update', what: update.name, from: update.from, to: update.to };
  const known = list.filter(({ name }) => name !== 'Configuration');
  if (!known.length) return { type: 'other', icon: 'commit', what: 'Configuration', ...(title ? { to: title } : {}) };
  if (known.length === 1)
    return { type: 'settings', icon: known[0]!.icon, what: known[0]!.name, from: known[0]!.from, to: known[0]!.to };
  const names = known.map(({ name }) => name);
  const more = names.length - MOST_NAMES;
  return {
    type: 'settings',
    icon: 'sliders',
    what: 'Settings',
    to: [...names.slice(0, MOST_NAMES), ...(more > 0 ? [`${more} more`] : [])].join(', '),
  };
};
