export interface Sample {
  name: string;
  labels: Record<string, string>;
  value: number;
}

const escapes: Record<string, string> = { '\\n': '\n', '\\"': '"', '\\\\': '\\' };

export function samplesOf(text: string): Sample[] {
  return [...text.matchAll(/^(\w+)\{(.*)\} (\S+)$/gm)].map(([, name, labels, value]) => ({
    name: name!,
    labels: Object.fromEntries(
      [...labels!.matchAll(/(\w+)="((?:\\.|[^"\\])*)"/g)].map(([, key, content]) => [
        key!,
        content!.replace(/\\[n"\\]/g, (part) => escapes[part]!),
      ]),
    ),
    value: Number(value),
  }));
}
