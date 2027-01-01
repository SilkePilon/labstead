import { useEffect, useMemo, useState } from 'react';
import { Button } from '../components/arc/button/button';
import { useCall, useItem, useMay } from '../live/hooks';
import type { ItemOf } from '../live/kinds';
import { Frame } from '../open/Sheet';
import { keepPlace, type View } from '../state/ui';
import { Editor } from '../ui/editor';
import { Fold } from '../ui/fold';
import { languageOf } from '../ui/highlight';
import { Icon } from '../ui/icon';
import { ItemMark } from '../ui/mark';
import { Tabs } from '../ui/tabs';
import { forget, nameOf, useTexts, write } from './file-texts';
import { type Edit, Pending } from './settings/Pending';
import { usePlan, useSetup } from './settings/state';

export default function FilesView({ id = '', tab }: View) {
  const { item: app } = useItem('app', id);
  if (!app)
    return (
      <Frame lead={<Icon name="file" size={18} />} title="Files">
        <p className="none">App not found</p>
      </Frame>
    );
  return <Found app={app} first={tab} />;
}

function Found({ app, first }: { app: ItemOf<'app'>; first?: string }) {
  const may = useMay('change');
  const setup = useSetup(app.id);
  const { data, state, fault, again } = useCall('apps.files', may ? { id: app.id } : null, { fresh: 1000 });
  const all = useTexts(app.id, data);
  const [path, setPath] = useState(first);
  const shown = all.find(({ file }) => file.path === path) ?? all[0];
  const changed = all.filter((one) => one.changed);
  const { stage } = setup;
  const calm = stage === 'idle' || stage === 'failed';
  const input = useMemo(
    () =>
      changed.length
        ? { files: changed.map(({ file, text }) => ({ path: file.path, version: file.version, text })) }
        : null,
    [all],
  );
  const { plan } = usePlan(app.id, calm ? input : null);
  const faults = (plan?.faults ?? []).filter((one) => one.path === shown?.file.path);
  useEffect(() => keepPlace({ tab: shown?.file.path }));
  const ended = stage === 'done' || (stage === 'open' && changed.length > 0);
  useEffect(() => {
    if (ended) void again().then(() => forget(app.id));
  }, [ended]);

  const edit: Edit = {
    rows: changed.map(({ file }) => ({
      id: file.path,
      icon: 'file',
      name: nameOf(file.path),
      to: 'Edited',
      undo: () => write(app.id, file, file.text),
    })),
    input,
    restarts: plan?.restarts ?? true,
    around: 2,
    discard: () => forget(app.id),
  };
  const other = !changed.length && !calm;
  const names = all.map(({ file }) => nameOf(file.path));
  const labelOf = (one: string, i: number) =>
    names.filter((name) => name === names[i]).length > 1 ? one.split('/').slice(-2).join('/') : names[i]!;
  return (
    <Frame
      className="logs-body"
      lead={<ItemMark item={app} size={42} />}
      title={shown ? nameOf(shown.file.path) : 'Files'}
      note={shown?.file.path ?? app.name}
      bar={
        all.length > 1 ? (
          <Tabs
            label="File"
            options={all.map(({ file }, i) => ({ value: file.path, label: labelOf(file.path, i) }))}
            value={shown?.file.path ?? ''}
            onValueChange={setPath}
          />
        ) : undefined
      }
      actions={
        shown && !shown.file.writes ? (
          <span className="quiet">
            <Icon name="lock" size={14} /> Read only
          </span>
        ) : shown?.file.hidden.length ? (
          <span className="quiet">
            {shown.file.hidden.length} hidden {shown.file.hidden.length === 1 ? 'value' : 'values'}
          </span>
        ) : undefined
      }
      fold={
        <Fold open={changed.length > 0 || !calm}>
          <Pending app={app} setup={setup} edit={other ? undefined : edit} />
        </Fold>
      }
    >
      {shown ? (
        <>
          {faults.length > 0 && (
            <ul className="edit-faults">
              {faults.map((one) => (
                <li key={`${one.line} ${one.text}`}>
                  <Icon name="alert" size={15} />
                  {one.line && <b className="tab">Line {one.line}</b>}
                  <span>{one.text}</span>
                </li>
              ))}
            </ul>
          )}
          <Editor
            key={shown.file.path}
            label={shown.file.path}
            value={shown.text}
            language={languageOf(shown.file.path)}
            faults={faults}
            readOnly={!shown.file.writes || !calm}
            onChange={(text) => write(app.id, shown.file, text)}
          />
        </>
      ) : (
        <div className="none logs-fault">
          <p>
            {!may
              ? 'No permission to read files'
              : state === 'loading'
                ? 'Loading files…'
                : (fault ?? 'This app has no files')}
          </p>
          {fault && (
            <Button size="sm" variant="secondary" onClick={() => void again()}>
              Retry
            </Button>
          )}
        </div>
      )}
    </Frame>
  );
}
