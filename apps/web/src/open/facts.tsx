import type { FieldInfo } from '@labstead/sdk';
import { Fragment } from 'react';
import { useFormat } from '../format';
import { useItems } from '../live/hooks';
import { type AnyItem, kindOf } from '../live/kinds';
import { pushView } from '../state/ui';

const MOST = 4;

function Linked({ kind, ids }: { kind: string; ids: string[] }) {
  const { items } = useItems(kind);
  if (ids.length > MOST) return `${ids.length} ${kindOf(kind)?.plural.toLowerCase() ?? ''}`.trim();
  return ids.map((id, at) => (
    <Fragment key={id}>
      {at > 0 && ', '}
      <button type="button" className="link" onClick={() => pushView({ name: kind, id })}>
        {items.find((item) => item.id === id)?.name ?? id}
      </button>
    </Fragment>
  ));
}
const isSafe = (link: string) => /^https?:\/\//i.test(link);

export function Value({ item, field, info }: { item: AnyItem; field: string; info: FieldInfo }) {
  const format = useFormat();
  const value = item[field];
  if (info.type === 'ref' && info.kind) return <Linked kind={info.kind} ids={[String(value)]} />;
  if (info.type === 'refs' && info.kind) return <Linked kind={info.kind} ids={value as string[]} />;
  if (info.type === 'link' && typeof value === 'string' && isSafe(value))
    return (
      <a className="link" href={value} target="_blank" rel="noreferrer">
        {value.replace(/^https?:\/\/|\/$/gi, '')}
      </a>
    );
  const size = info.of ? item[info.of] : undefined;
  const text = format.text(value, info, field);
  return typeof size === 'number' && size > 0 ? `${text} of ${format.text(size, info, field)}` : text;
}
