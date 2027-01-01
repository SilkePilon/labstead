import type { FieldInfo } from '@labstead/sdk';
import { type FocusEvent, useEffect, useRef, useState } from 'react';
import { Button } from '../components/arc/button/button';
import { faultOf } from '../live/call';
import { Icon } from '../ui/icon';
import { Field } from '../ui/tabs';
import { isBlank, isComplete, type Row, type RowText, readRows, textOfRows } from './row-values';
import { labelOf } from './use-connect';

export function Rows({
  label,
  info,
  value,
  save,
}: {
  label: string;
  info: FieldInfo;
  value: unknown;
  save: (rows: Row[]) => Promise<void>;
}) {
  const fields = info.fields ?? {};
  const shown = Object.entries(fields).filter(([, { hidden }]) => !hidden);
  const saved = JSON.stringify(textOfRows(value, fields));
  const [rows, setRows] = useState<RowText[]>(() => JSON.parse(saved));
  const [fresh, setFresh] = useState(-1);
  const [fault, setFault] = useState('');
  const sent = useRef(saved);
  useEffect(() => {
    if (saved !== sent.current) setRows(JSON.parse(saved));
    sent.current = saved;
  }, [saved]);
  const settle = async (next: RowText[]) => {
    if (!next.every((row) => isBlank(row, fields) || isComplete(row, fields))) return;
    try {
      const read = readRows(next, fields);
      const text = JSON.stringify(textOfRows(read, fields));
      if (text !== sent.current) {
        sent.current = text;
        await save(read);
      }
      setFault('');
    } catch (error) {
      sent.current = saved;
      setFault(faultOf(error));
    }
  };
  const write = (at: number, id: string, text: string) =>
    setRows(rows.map((row, index) => (index === at ? { ...row, [id]: text } : row)));
  const remove = (at: number) => {
    const next = rows.filter((_, index) => index !== at);
    setRows(next);
    void settle(next);
  };
  const add = () => {
    setFresh(rows.length);
    setRows([...rows, {}]);
  };
  const leave = ({ currentTarget, relatedTarget }: FocusEvent<HTMLDivElement>) => {
    if (!currentTarget.contains(relatedTarget)) void settle(rows);
  };
  return (
    <li className="option-rows">
      <span className="text">
        <b>{label}</b>
        {info.what && <span>{info.what}</span>}
      </span>
      <Button size="sm" variant="secondary" onClick={add}>
        Add row
      </Button>
      {rows.map((row, at) => (
        <div key={at} className="option-row" onBlur={leave}>
          {shown.map(([id, field], place) => (
            <Field
              key={id}
              label={`${labelOf(id, field)}${field.example ? `, for example ${field.example}` : ''}`}
              value={row[id] ?? ''}
              focus={at === fresh && place === 0}
              onValueChange={(text) => write(at, id, text)}
              onEnter={() => void settle(rows)}
            />
          ))}
          <button
            type="button"
            className="field-clear"
            aria-label={`Remove ${row[shown[0]?.[0] ?? '']?.trim() || 'row'}`}
            onClick={() => remove(at)}
          >
            <Icon name="close" size={14} weight={2} />
          </button>
        </div>
      ))}
      {fault && (
        <p className="warn-text" role="alert">
          {fault}
        </p>
      )}
    </li>
  );
}
