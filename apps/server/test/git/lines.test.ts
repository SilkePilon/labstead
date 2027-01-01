import { describe, expect, it } from 'vitest';
import { linesOf, merge3, readDiff } from '../../src/git/lines.ts';

const base = 'a\nb\nc\nd\ne\n';

describe('merge3', () => {
  it('joins changes on different lines', () => {
    expect(merge3(base, 'a\nB\nc\nd\ne\n', 'a\nb\nc\nd\nE\n')).toBe('a\nB\nc\nd\nE\n');
    expect(merge3(base, 'a\nb\nc\nd\ne\nf\n', 'x\na\nb\nc\nd\ne\n')).toBe('x\na\nb\nc\nd\ne\nf\n');
    expect(merge3(base, 'b\nc\nd\ne\n', 'a\nb\nc\nd\n')).toBe('b\nc\nd\n');
  });
  it('takes the same change once', () => {
    expect(merge3(base, 'a\nB\nc\nd\ne\n', 'a\nB\nc\nd\nE\n')).toBe('a\nB\nc\nd\nE\n');
  });
  it('gives up when both changed the same lines', () => {
    expect(merge3(base, 'a\nB\nc\nd\ne\n', 'a\nX\nc\nd\ne\n')).toBeNull();
    expect(merge3(base, 'a\nb\nnew\nc\nd\ne\n', 'a\nb\nother\nc\nd\ne\n')).toBeNull();
    expect(merge3(base, 'a\nd\ne\n', 'a\nb\nC\nd\ne\n')).toBeNull();
  });
  it('agrees with a plain replay on random edits', () => {
    let seed = 7;
    const random = (below: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % below;
    for (let round = 0; round < 300; round++) {
      const lines = Array.from({ length: 12 }, (_, i) => `line ${i}\n`);
      const [first, second] = [random(5), 7 + random(5)];
      const one = lines.with(first, `one ${round}\n`);
      const two = lines.with(second, `two ${round}\n`);
      const both = one.with(second, `two ${round}\n`).join('');
      expect(merge3(lines.join(''), one.join(''), two.join(''))).toBe(both);
      expect(merge3(one.join(''), both, lines.join(''))).toBe(two.join(''));
    }
  });
  it('keeps windows line ends and a missing last line end', () => {
    expect(merge3('a\r\nb\r\nc', 'A\r\nb\r\nc', 'a\r\nb\r\nC')).toBe('A\r\nb\r\nC');
  });
});

describe('linesOf and readDiff', () => {
  it('shows changed lines with their surroundings', () => {
    expect(linesOf(base, 'a\nb\nC\nd\ne\n', 1)).toEqual([
      { side: ' ', text: 'b' },
      { side: '-', text: 'c' },
      { side: '+', text: 'C' },
      { side: ' ', text: 'd' },
      { side: ' ', text: 'e' },
    ]);
  });
  it('reads a diff with new, removed and oddly named files', () => {
    const files = readDiff(`diff --git a/a.yaml b/a.yaml
index 1..2 100644
--- a/a.yaml
+++ b/a.yaml
@@ -1,2 +1,2 @@
 one
-- old
+-- new
diff --git a/b b/b
new file mode 100644
--- /dev/null
+++ b/b
@@ -0,0 +1 @@
+x
\\ No newline at end of file
diff --git "a/\\303\\274.yaml" "b/\\303\\274.yaml"
--- "a/\\303\\274.yaml"
+++ /dev/null
@@ -1 +0,0 @@
-x
`);
    expect(files.map(({ path, created, removed }) => [path, created, removed])).toEqual([
      ['a.yaml', false, false],
      ['b', true, false],
      ['ü.yaml', false, true],
    ]);
    expect(files[0]!.lines).toEqual([
      { side: ' ', text: 'one' },
      { side: '-', text: '- old' },
      { side: '+', text: '-- new' },
    ]);
  });
});
