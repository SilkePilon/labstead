import type { Any, Row } from './api.ts';
import { command } from './offers.ts';
import type { Product } from './product.ts';
import { rowsOf } from './queue.ts';

const LONGEST = 90;
const reasonOf = (text: unknown) =>
  String(text ?? 'The import failed')
    .split('\n', 1)[0]!
    .replace(/^[\w.]+Exception: /, '');

async function waitFor(lab: Any, product: Product, id: number): Promise<void> {
  for (let second = 0; second < LONGEST; second++) {
    const { status, message, exception } = await lab.get<Row>(`${product.api}/command/${id}`);
    if (status === 'completed') return;
    if (/^(failed|aborted|cancelled|orphaned)$/.test(status)) throw new Error(reasonOf(exception ?? message));
    await lab.sleep('1s');
  }
  lab.note(`The import continues in ${product.name}`);
}

export async function confirmImport(lab: Any, product: Product, id: string): Promise<void> {
  const rows = await rowsOf(lab, product, id);
  const [record] = rows as [Row, ...Row[]];
  lab.step('Reading the files');
  const found = await lab.get<Row[]>(`${product.api}/manualimport`, {
    query: { downloadId: record.downloadId, filterExistingFiles: false },
    timeout: '100s',
  });
  const files = found.flatMap((candidate) => {
    const file = product.importOf(candidate, rows);
    return file ? { ...file, downloadId: record.downloadId } : [];
  });
  if (!files.length)
    throw new Error(
      found.length
        ? `${product.name} cannot tell what the files are. Import them in ${product.name}`
        : `${product.name} found no files to import`,
    );
  lab.step('Importing');
  const { id: started } = await command(lab, product, 'ManualImport', { importMode: 'auto', files });
  await waitFor(lab, product, started);
}
