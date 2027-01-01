import type { ImportOffer, ImportPreview, ImportResult } from '@labstead/protocol';
import { useState } from 'react';
import { Working } from '../dither/busy';
import { useFormat } from '../format';
import { faultOf, run } from '../live/call';
import { useCall, useDoc } from '../live/hooks';
import { and, plural } from '../plugins/words';
import { Go } from '../ui/act';
import { Icon, type IconName } from '../ui/icon';
import { GREEN, LitIcon } from '../ui/lit';
import { AppMark } from '../ui/logo';

const LARGEST = 20_000_000;
type Files = Record<string, string>;
const base64 = (file: File) =>
  new Promise<string>((done, failed) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => failed(new Error(`${file.name} could not be read`));
    reader.readAsDataURL(file);
  });

const rowsOf = (preview: ImportPreview): [icon: IconName, text: string][] => {
  const ready = preview.connections.filter(({ state }) => state === 'ready').length;
  const rows: [IconName, string | 0][] = [
    ['pods', preview.pages.length && plural(preview.pages.length, 'page')],
    ['apps', preview.apps.length && `${plural(preview.apps.length, 'app')} with name and address`],
    ['link', preview.links.length && plural(preview.links.length, 'link')],
    ['key', ready && plural(ready, 'connection')],
    ['activity', preview.checks.length && plural(preview.checks.length, 'uptime check')],
    ['update', preview.rules.length && plural(preview.rules.length, 'update rule')],
  ];
  return rows.filter((row): row is [IconName, string] => Boolean(row[1]));
};
const leftOut = (preview: ImportPreview) => [
  ...preview.connections.flatMap(({ name, state, fault }) =>
    state === 'refused' ? [`${name}: ${fault ?? 'key refused'}`] : state === 'missing' ? [`${name}: no plugin`] : [],
  ),
  ...preview.skipped,
];

function Upload({ offer, onFiles }: { offer: ImportOffer; onFiles: (files: Files) => void }) {
  const [fault, setFault] = useState('');
  const read = async (list: FileList | null) => {
    if (!list?.length) return;
    setFault('');
    try {
      const big = [...list].find(({ size }) => size > LARGEST * 0.7);
      if (big) throw new Error(`${big.name} is larger than 14 MB`);
      onFiles(Object.fromEntries(await Promise.all([...list].map(async (file) => [file.name, await base64(file)]))));
    } catch (error) {
      setFault(faultOf(error));
    }
  };
  return (
    <div className="import-files">
      <ul>
        {offer.files.map(({ name, what }) => (
          <li key={name}>
            <b>{name}</b> {what}
          </li>
        ))}
      </ul>
      <label className="act">
        Select files
        <input type="file" multiple onChange={(event) => void read(event.target.files)} />
      </label>
      {fault && <p className="key-fault">{fault}</p>}
    </div>
  );
}

export function ImportCard({ offer, skip }: { offer: ImportOffer; skip?: () => void }) {
  const format = useFormat();
  const [files, setFiles] = useState<Files | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [state, setState] = useState<'ask' | 'busy'>('ask');
  const [fault, setFault] = useState('');
  const input = offer.ready || files ? { id: offer.id, ...(files && { files }) } : null;
  const done = result !== null || offer.done !== null;
  const {
    data,
    state: reading,
    fault: unread,
    again,
  } = useCall('imports.preview', done ? null : input, { fresh: 60_000 });
  const apply = async () => {
    if (!input || state === 'busy') return;
    setState('busy');
    setFault('');
    try {
      setResult(await run('imports.apply', input));
    } catch (error) {
      setFault(faultOf(error));
    }
    setState('ask');
  };
  const rows = data ? rowsOf(data) : [];
  const skipped = data ? leftOut(data) : [];
  return (
    <section className="card import" aria-label={offer.name}>
      <header>
        <AppMark name={offer.logo} label={offer.name} size={46} />
        <span className="text">
          <b>{offer.name}</b>
          <span>{done ? 'Imported' : offer.about}</span>
        </span>
        {done && <LitIcon icon="check" on tone={GREEN} />}
      </header>
      {done ? (
        <div className="import-body">
          {result?.done.length ? <p>{and.format(result.done)}</p> : offer.done && <p>{format.ago(offer.done)}</p>}
          {result?.failed.map((text) => (
            <p key={text} className="warn-text">
              {text}
            </p>
          ))}
        </div>
      ) : !input ? (
        <Upload offer={offer} onFiles={setFiles} />
      ) : reading === 'loading' ? (
        <p className="import-wait" role="status">
          <span className="lit-icon">
            <Working />
            <Icon name="search" size={15} />
          </span>
          Reading settings…
        </p>
      ) : !data ? (
        <div className="import-body">
          <p className="key-fault">{unread ?? 'The settings could not be read'}</p>
          <div className="import-foot">
            <Go label="Retry" run={() => void again()} />
            {offer.files.length > 0 && !files && <Upload offer={offer} onFiles={setFiles} />}
          </div>
        </div>
      ) : (
        <div className="import-body">
          {rows.length ? (
            <ul className="import-rows">
              {rows.map(([icon, text]) => (
                <li key={text}>
                  <Icon name={icon} size={16} /> {text}
                </li>
              ))}
            </ul>
          ) : (
            <p>Nothing new to import</p>
          )}
          {data.known > 0 && <p className="import-known">{plural(data.known, 'item')} already here</p>}
          {skipped.length > 0 && (
            <details>
              <summary>{skipped.length} skipped</summary>
              <ul>
                {skipped.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </details>
          )}
          {fault && (
            <p className="key-fault" role="alert">
              {fault}
            </p>
          )}
          {rows.length > 0 && (
            <div className="import-foot">
              <button
                type="button"
                className="act main"
                data-state={state === 'busy' ? 'busy' : undefined}
                aria-disabled={state === 'busy'}
                onClick={apply}
              >
                {state === 'busy' && <Working />}
                <span className="flick-word">{state === 'busy' ? 'Importing…' : 'Import'}</span>
              </button>
              {skip && <Go label="Skip" run={skip} />}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function useImports() {
  return (useDoc('discovery')?.imports ?? []).filter(({ ready, app, done }) => ready || app || done !== null);
}
export function Importing() {
  const offers = useImports();
  const [skipped, setSkipped] = useState<string[]>([]);
  const shown = offers.filter(({ id }) => !skipped.includes(id));
  return (
    <div className="imports">
      {shown.map((offer) => (
        <ImportCard key={offer.id} offer={offer} skip={() => setSkipped([...skipped, offer.id])} />
      ))}
      {!shown.length && (
        <div className="card keys-none">
          <Icon name="check" size={22} weight={2} />
          <span>Nothing to import</span>
        </div>
      )}
    </div>
  );
}
