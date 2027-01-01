import type { Json, YamlEdit } from '@labstead/sdk';
import { HostError } from '@labstead/sdk/runtime';

const options = { merge: true, logLevel: 'silent', maxAliasCount: 1000 } as const;

export async function parseYaml(text: string, { all = false }: { all?: boolean } = {}): Promise<Json> {
  const { parseAllDocuments } = await import('yaml');
  const documents = parseAllDocuments(text, options);
  const problem = documents.flatMap(({ errors }) => errors)[0];
  if (problem) throw new HostError('input', `The YAML has a mistake: ${problem.message.split('\n')[0]}`);
  const values = [...documents].map((document) => document.toJS({ maxAliasCount: options.maxAliasCount }) as Json);
  return all || values.length > 1 ? values : (values[0] ?? null);
}

export async function writeYaml(value: Json): Promise<string> {
  const { stringify } = await import('yaml');
  return stringify(value, { lineWidth: 0, aliasDuplicateObjects: false });
}

export async function editText(text: string, edits: YamlEdit[]): Promise<string> {
  const { editYaml } = await import('./edit.ts');
  return editYaml(text, edits);
}
