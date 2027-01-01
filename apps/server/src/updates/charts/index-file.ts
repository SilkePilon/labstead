import { parse } from 'yaml';

export interface ChartInfo {
  version: string;
  appVersion?: string;
  createdAt: number | null;
  kube?: string;
  links: string[];
  deprecated: boolean;
  preview: boolean;
  security: boolean;
  changes: string[];
}
export interface RawChart {
  version?: string;
  appVersion?: string | number;
  created?: string;
  kubeVersion?: string;
  home?: string;
  sources?: string[];
  deprecated?: boolean;
  annotations?: Record<string, string>;
}

const changesOf = (text: string | undefined): string[] => {
  if (!text) return [];
  try {
    const list: unknown = parse(text);
    if (!Array.isArray(list)) return [];
    return list.flatMap((entry) => {
      if (typeof entry === 'string') return [entry];
      const { kind, description } = entry as { kind?: string; description?: string };
      return description ? [kind ? `${kind}: ${description}` : description] : [];
    });
  } catch {
    return [];
  }
};

export const chartInfo = (raw: RawChart, created?: string): ChartInfo => {
  const time = Date.parse(created ?? raw.created ?? '');
  const notes = raw.annotations ?? {};
  return {
    version: String(raw.version ?? ''),
    ...(raw.appVersion !== undefined && { appVersion: String(raw.appVersion) }),
    createdAt: Number.isFinite(time) ? time : null,
    ...(raw.kubeVersion && { kube: raw.kubeVersion }),
    links: [...(raw.sources ?? []), ...(raw.home ? [raw.home] : [])],
    deprecated: raw.deprecated === true,
    preview: String(notes['artifacthub.io/prerelease']) === 'true',
    security: String(notes['artifacthub.io/containsSecurityUpdates']) === 'true',
    changes: changesOf(notes['artifacthub.io/changes']),
  };
};

const indentOf = (line: string) => line.length - line.trimStart().length;
const isBlank = (line: string) => !line.trim() || line.trimStart().startsWith('#');

const blockOf = (text: string, name: string) => {
  const start = /^entries:[ \t]*\r?$/m.exec(text);
  if (!start) return undefined;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const key = new RegExp(`^([ \\t]+)["']?${escaped}["']?:[ \\t]*\\r?\\n`, 'gm');
  key.lastIndex = start.index;
  const first = /\n([ \t]+)\S/.exec(text.slice(start.index, start.index + 2000))?.[1]?.length;
  for (let found = key.exec(text); found; found = key.exec(text)) {
    if (found[1]!.length !== first) continue;
    const from = key.lastIndex;
    const next = new RegExp(`^(?:[ \\t]{0,${first}}[^\\s-#]|\\S)`, 'gm');
    next.lastIndex = from;
    let end = next.exec(text);
    while (end && /^[ \t]*- /.test(text.slice(end.index, end.index + first! + 2))) end = next.exec(text);
    return text.slice(from, end?.index ?? text.length);
  }
  return undefined;
};

export interface ChartEntry {
  version: string;
  read(): ChartInfo;
}

const splitEntries = (block: string): ChartEntry[] => {
  const lines = block.split('\n');
  const first = lines.find((line) => !isBlank(line));
  if (!first) return [];
  const dash = indentOf(first);
  const parts: string[][] = [];
  for (const line of lines) {
    if (line.startsWith('-', dash) && indentOf(line) === dash) parts.push([]);
    parts.at(-1)?.push(line);
  }
  return parts.flatMap((part) => {
    const key = new RegExp(`^(?: {${dash}}- +| {${dash + 2}})version:[ \\t]*["']?([^"'\\s#]+)`);
    const version = part.map((line) => key.exec(line)?.[1]).find(Boolean);
    if (!version) return [];
    return [{ version, read: () => chartInfo((parse(part.join('\n')) as RawChart[])[0]!) }];
  });
};

export const readIndex = (text: string, name: string): ChartEntry[] => {
  const block = blockOf(text, name);
  if (block !== undefined) return splitEntries(block);
  if (text.length > 1_500_000) return [];
  const all = (parse(text) as { entries?: Record<string, RawChart[]> } | null)?.entries?.[name] ?? [];
  return all.flatMap((raw) => (raw.version ? [{ version: raw.version, read: () => chartInfo(raw) }] : []));
};
