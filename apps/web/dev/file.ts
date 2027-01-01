import type { FileFault, Settings, SettingsPatch } from '@labstead/protocol';
import { readDocument, writeDocument } from '../../server/src/settings/file/document.ts';
import { generalSections } from '../../server/src/settings/file/general.ts';

const order = ['name', 'assistant', 'save_changes', 'metrics', 'website_icons', 'units', 'look', 'attention'];
export function createFile(settings: () => Settings, save: (patch: SettingsPatch) => void) {
  const core = { settings: { get: settings }, plugins: { providers: () => [] } };
  const sections = generalSections(core as never, save).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  let last: string | null = null;
  const read = (text: string) => {
    const file = readDocument(text);
    const unknown = Object.keys(file.values)
      .filter((key) => !sections.some((section) => section.key === key))
      .map((key): FileFault => ({ line: file.line(key), text: `Unknown setting “${key}”` }));
    const reads = file.faults.length
      ? []
      : sections.map((section) => section.read(file.values[section.key], file.line as never));
    return { faults: [...file.faults, ...unknown, ...reads.flatMap((one) => one.faults)], reads };
  };
  return {
    'settings.file': () => ({
      text: writeDocument(Object.fromEntries(sections.map((section) => [section.key, section.write()])), last),
    }),
    'settings.check'({ text }: { text: string }) {
      const { faults, reads } = read(text);
      return { faults, changes: faults.length ? [] : reads.flatMap((one) => one.changes) };
    },
    'settings.apply'({ text }: { text: string }) {
      const { faults, reads } = read(text);
      if (faults.length) return { faults };
      for (const one of reads) void one.apply(undefined as never);
      last = text;
      return { faults: [] };
    },
  };
}
