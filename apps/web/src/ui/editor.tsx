import { type KeyboardEvent, memo, useLayoutEffect, useMemo, useRef } from 'react';
import { type Language, pieces } from './highlight';
import { Icon } from './icon';

export interface EditorFault {
  line?: number;
  text: string;
}
const INDENT = '  ';

const Line = memo(function Line({ text, language, fault }: { text: string; language: Language; fault?: string }) {
  return (
    <span className="edit-line" data-fault={fault ? '' : undefined}>
      {pieces(text, language).map(([part, tint], i) => (
        <span key={i} className={tint && `tint-${tint}`}>
          {part}
        </span>
      ))}
      {'\n'}
    </span>
  );
});

export function Editor({
  label,
  value,
  language,
  faults = [],
  readOnly,
  onChange,
}: {
  label: string;
  value: string;
  language: Language;
  faults?: EditorFault[];
  readOnly?: boolean;
  onChange: (value: string) => void;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => value.split('\n'), [value]);
  const wrong = useMemo(
    () => new Map(faults.flatMap(({ line, text }) => (line ? [[line, text] as const] : []))),
    [faults],
  );
  const first = faults.find(({ line }) => line)?.line;
  useLayoutEffect(() => {
    const row = first && box.current?.querySelector<HTMLElement>(`[data-line="${first}"]`);
    if (row) row.scrollIntoView({ block: 'nearest' });
  }, [first]);

  const insert = (text: string) => {
    const node = area.current!;
    if (!document.execCommand('insertText', false, text)) {
      node.setRangeText(text, node.selectionStart, node.selectionEnd, 'end');
      onChange(node.value);
    }
  };
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (readOnly || event.ctrlKey || event.metaKey || event.altKey) return;
    const { selectionStart: at, selectionEnd: end, value: text } = event.currentTarget;
    const start = text.lastIndexOf('\n', at - 1) + 1;
    if (event.key === 'Tab' && at === end && !event.shiftKey) {
      event.preventDefault();
      insert(INDENT);
    } else if (event.key === 'Enter') {
      const before = text.slice(start, at);
      const space = /^\s*/.exec(before)![0];
      event.preventDefault();
      insert(`\n${space}${language === 'yaml' && /:\s*([|>][+-]?)?$/.test(before) ? INDENT : ''}`);
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      event.preventDefault();
      event.currentTarget.blur();
    }
  };
  return (
    <div ref={box} className="edit" data-off={readOnly || undefined}>
      <ol className="edit-numbers tab" aria-hidden>
        {lines.map((_, i) => (
          <li key={i} data-line={i + 1} data-fault={wrong.has(i + 1) ? '' : undefined}>
            {wrong.has(i + 1) ? <Icon name="alert" size={12} weight={2} /> : i + 1}
          </li>
        ))}
      </ol>
      <div className="edit-text">
        <pre aria-hidden>
          {lines.map((line, i) => (
            <Line key={i} text={line} language={language} fault={wrong.get(i + 1)} />
          ))}
        </pre>
        <textarea
          ref={area}
          aria-label={label}
          aria-invalid={faults.length > 0}
          value={value}
          readOnly={readOnly}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          wrap="off"
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={keys}
        />
      </div>
    </div>
  );
}
