const legend = {
  control: 'shows and controls',
  show: 'shows',
  send: 'sends alerts',
  model: 'answers questions',
};
export interface Row {
  name: string;
  items: { label: string; what: string; state: keyof typeof legend }[];
}

const SIZE = 13;
const PAD = 20;
const NAMES = 130;
const COLUMN = 176;
const COLUMNS = 4;
const COUNT = 36;
const WIDE = PAD + NAMES + COLUMNS * COLUMN + COUNT + PAD;
const LINE = 23;
const GAP = 12;

const style = `
    .t { fill: #1f2328; font: 600 16px -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; }
    .n { fill: #1f2328; font: 600 13px -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; }
    .i { fill: #1f2328; font: 13px -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; }
    .c { fill: #59636e; font: 12px -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; }
    .control { fill: #2d68de; }
    .show { fill: #9dbcf5; }
    .send { fill: #1a7f5a; }
    .model { fill: #8c959f; }
    @media (prefers-color-scheme: dark) {
      .t, .n, .i { fill: #e6edf3; }
      .c { fill: #8b949e; }
      .control { fill: #4f86e8; }
      .show { fill: #1f3c70; }
      .send { fill: #2f9e74; }
      .model { fill: #6e7681; }
    }
  `;
const clean = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export const drawMap = (title: string, rows: Row[]) => {
  const parts: string[] = [];
  let y = 54;
  const text = (kind: string, x: number, words: string, more = '') =>
    parts.push(`  <text class="${kind}" x="${x}" y="${y + SIZE - 2}"${more}>${clean(words)}</text>`);
  const square = (x: number, state: string, tip = '') =>
    parts.push(`  <rect class="${state}" x="${x}" y="${y}" width="${SIZE}" height="${SIZE}" rx="3">${tip}</rect>`);
  for (const { name, items } of rows) {
    text('n', PAD, name);
    text('c', WIDE - PAD, String(items.length), ' text-anchor="end"');
    items.forEach(({ label, what, state }, index) => {
      if (index > 0 && index % COLUMNS === 0) y += LINE;
      const x = PAD + NAMES + (index % COLUMNS) * COLUMN;
      square(x, state, `<title>${clean(what)}</title>`);
      text('i', x + SIZE + 7, label);
    });
    y += LINE + GAP;
  }
  y += 4;
  let x = PAD;
  const used = new Set<string>(rows.flatMap(({ items }) => items.map(({ state }) => state)));
  for (const [state, label] of Object.entries(legend)) {
    if (!used.has(state)) continue;
    square(x, state);
    text('c', x + SIZE + 6, label);
    x += SIZE + 6 + label.length * 6.5 + 22;
  }
  const tall = y + SIZE + PAD;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDE}" height="${tall}" viewBox="0 0 ${WIDE} ${tall}" role="img" aria-label="${clean(title)}">
  <title>${clean(title)}</title>
  <style>${style}</style>
  <text class="t" x="${PAD}" y="30" aria-hidden="true">${clean(title)}</text>
${parts.join('\n')}
</svg>
`;
};
