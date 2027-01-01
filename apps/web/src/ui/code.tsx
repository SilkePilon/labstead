import { AnimatePresence, motion } from 'motion/react';
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Dither } from '../dither/charts';
import { mint, type Paint, red, shade } from '../dither/engine';
import { Icon } from './icon';

export type Diff = [path: string, ...lines: string[]];
const LINE = 23;
const PAD = 7;

const words = (line: string) => line.slice(2).split(/([\s:=@/,"']+)/);
function same(a: string[], b: string[]) {
  let from = 0;
  while (from < Math.min(a.length, b.length) && a[from] === b[from]) from++;
  let to = 0;
  while (to < Math.min(a.length, b.length) - from && a[a.length - 1 - to] === b[b.length - 1 - to]) to++;
  return [from, to] as const;
}
function pairsOf(lines: string[]) {
  const other: (string | undefined)[] = [];
  for (let i = 0; i < lines.length; ) {
    let mid = i;
    while (lines[mid]?.[0] === '-') mid++;
    let end = mid;
    while (lines[end]?.[0] === '+') end++;
    for (let k = i; k < mid; k++) other[k] = lines[mid + k - i] && mid + k - i < end ? lines[mid + k - i] : undefined;
    for (let k = mid; k < end; k++) other[k] = mid > i ? lines[Math.min(mid - 1, i + k - mid)] : undefined;
    i = Math.max(end, i + 1);
  }
  return other;
}
function Words({ line, other }: { line: string; other?: string }): ReactNode {
  const mine = words(line);
  const [from, to] = other ? same(mine, words(other)) : [0, 0];
  const until = mine.length - to;
  if (from + to < 2 || from === until) return <b>{line.slice(2)}</b>;
  return (
    <>
      {mine.slice(0, from).join('')}
      <b>{mine.slice(from, until).join('')}</b>
      {mine.slice(until).join('')}
    </>
  );
}

export function Code({ lines }: { lines: string[] }) {
  const pairs = useMemo(() => pairsOf(lines), [lines]);
  const paint = useMemo<Paint>(() => {
    const tall = lines.length * LINE + PAD * 2;
    return (frame) => {
      const { width, height } = frame;
      for (let y = 0; y < height; y++) {
        const line = lines[Math.floor((((y + 0.5) / height) * tall - PAD) / LINE)];
        if (line && line[0] !== ' ')
          for (let x = 0; x < width; x++)
            shade(frame, line[0] === '-' ? red : mint, x, y, 0.7 * (1 - (x + 0.5) / width) ** 1.1);
      }
    };
  }, [lines]);
  const text = useRef<HTMLPreElement>(null);
  useLayoutEffect(() => {
    const pre = text.current!;
    const part = [...pre.querySelectorAll('b')].find(
      (b) => b.offsetLeft > 60 && b.offsetLeft + b.offsetWidth > pre.clientWidth - 12,
    );
    if (part) pre.scrollLeft = part.offsetLeft + part.offsetWidth + 16 - pre.clientWidth;
  }, [lines]);
  return (
    <div className="code">
      <Dither paint={paint} className="code-light" />
      <pre ref={text} style={{ padding: `${PAD}px 16px`, lineHeight: `${LINE}px` }}>
        {lines.map((line, i) => {
          const Tag = line[0] === '-' ? 'del' : line[0] === '+' ? 'ins' : 'span';
          return (
            <Tag key={i}>
              <i>{line.slice(0, 2)}</i>
              <Words line={line} other={pairs[i]} />
            </Tag>
          );
        })}
      </pre>
    </div>
  );
}

const slide = { type: 'spring', visualDuration: 0.34, bounce: 0 } as const;
function File({
  file,
  full,
  first,
  fixed,
  onOpen,
}: {
  file: Diff;
  full?: Diff;
  first: boolean;
  fixed: boolean;
  onOpen?: (lines: number) => void;
}) {
  const [open, setOpen] = useState(first);
  const [all, setAll] = useState(false);
  const [path, ...few] = file;
  const lines = full ? full.slice(1) : few;
  const shown = useMemo(() => (all ? lines : few), [all, file, full]);
  const at = path.lastIndexOf('/');
  const near = path.lastIndexOf('/', at - 1) + 1;
  const count = (sign: string) => lines.filter((line) => line[0] === sign).length;
  const head = (
    <>
      <Icon name="file" size={16} />
      <b className="cut">{path.slice(at + 1)}</b>
      <span className="cut">
        <span className="file-far">{path.slice(0, near)}</span>
        {path.slice(near, at)}
      </span>
      <span className="file-count tab">
        {count('+') > 0 && <span className="plus">+{count('+')}</span>}
        {count('-') > 0 && <span className="minus">−{count('-')}</span>}
      </span>
    </>
  );
  return (
    <section className="file" data-open={open || undefined}>
      {fixed ? (
        <div className="file-head">{head}</div>
      ) : (
        <button
          type="button"
          className="file-head"
          aria-expanded={open}
          aria-label={`Changes in ${path}`}
          onClick={() => (setOpen(!open), onOpen?.(open ? 0 : few.length))}
        >
          {head}
          <Icon name="fold" size={16} weight={1.8} className="file-fold" />
        </button>
      )}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="body"
            className="file-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={slide}
          >
            <Code lines={shown} />
            {lines.length > few.length && (
              <button type="button" className="file-more" aria-expanded={all} onClick={() => setAll(!all)}>
                {all ? 'Show less' : `${lines.length - few.length} more lines`}
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
export function Files({
  files,
  full,
  open = false,
  fixed = false,
  className,
  onOpen,
}: {
  files: Diff[];
  full?: Diff[];
  open?: boolean;
  fixed?: boolean;
  className?: string;
  onOpen?: (lines: number) => void;
}) {
  return (
    <div className={`files ${className ?? ''}`}>
      {files.map((file) => (
        <File
          key={file[0]}
          file={file}
          full={full?.find(([path]) => path === file[0])}
          first={open || fixed}
          fixed={fixed}
          onOpen={onOpen}
        />
      ))}
    </div>
  );
}
