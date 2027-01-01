import type { FileFault } from '@labstead/protocol';
import { useEffect, useRef, useState } from 'react';
import { CopyButton } from '../components/arc/copy-button/copy-button';
import { faultOf, run } from '../live/call';
import { useList, useSettings } from '../live/hooks';
import { useBoards } from '../state/pages';
import { Editor } from '../ui/editor';
import { Icon } from '../ui/icon';

const NAME = 'homelab.yaml';
const PAUSE = 300;
const DONE_MS = 1800;
const MOST = 5;

export function File() {
  const settings = useSettings();
  const boards = useBoards();
  const plugins = useList('plugins');
  const names = useList('names');
  const [saved, setSaved] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [faults, setFaults] = useState<FileFault[]>([]);
  const [changes, setChanges] = useState<string[]>([]);
  const [state, setState] = useState<'idle' | 'checking' | 'busy' | 'done'>('idle');
  const [fault, setFault] = useState('');
  const turn = useRef(0);
  const shown = text ?? saved ?? '';
  const changed = text !== null && text !== saved;

  useEffect(() => {
    let gone = false;
    run('settings.file', {}).then(
      (answer) => !gone && setSaved(answer.text),
      (error) => !gone && setFault(faultOf(error)),
    );
    return () => void (gone = true);
  }, [settings, boards, plugins, names]);
  useEffect(() => {
    const own = ++turn.current;
    setChanges([]);
    if (!changed) return setFaults([]);
    setState('checking');
    const timer = setTimeout(async () => {
      try {
        const answer = await run('settings.check', { text: text! });
        if (own !== turn.current) return;
        setFaults(answer.faults);
        setChanges(answer.changes);
        setFault('');
      } catch (error) {
        if (own === turn.current) setFault(faultOf(error));
      }
      if (own === turn.current) setState('idle');
    }, PAUSE);
    return () => clearTimeout(timer);
  }, [text, changed]);

  const apply = async () => {
    setState('busy');
    try {
      const answer = await run('settings.apply', { text: text! });
      setFaults(answer.faults);
      if (answer.faults.length) return setState('idle');
      setSaved((await run('settings.file', {})).text);
      setText(null);
      setState('done');
      setTimeout(() => setState((now) => (now === 'done' ? 'idle' : now)), DONE_MS);
    } catch (error) {
      setFault(faultOf(error));
      setState('idle');
    }
  };
  const download = () => {
    const link = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(new Blob([shown], { type: 'application/yaml' })),
      download: NAME,
    });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), DONE_MS);
  };
  const wrong = faults.length > 0 || fault !== '';
  const word =
    state === 'checking'
      ? 'Checking…'
      : state === 'busy'
        ? 'Applying…'
        : state === 'done'
          ? 'Applied'
          : !changed
            ? 'Up to date'
            : changes.length
              ? `${changes.length} ${changes.length === 1 ? 'change' : 'changes'} to apply`
              : 'Only text or comments changed';
  return (
    <div className="file-tab">
      <div className="file-text">
        <Editor
          label={NAME}
          language="yaml"
          value={shown}
          faults={faults}
          readOnly={saved === null}
          onChange={setText}
        />
      </div>
      <aside>
        <span className="app-card" style={{ width: 46 }}>
          <Icon name="file" size={20} />
        </span>
        <h4>{NAME}</h4>
        {wrong ? (
          <ul className="file-faults" role="alert">
            {fault && <li>{fault}</li>}
            {faults.slice(0, MOST).map(({ line, text: what }) => (
              <li key={line + what}>
                {line ? `Line ${line}: ` : ''}
                {what}
              </li>
            ))}
            {faults.length > MOST && <li>{faults.length - MOST} more</li>}
          </ul>
        ) : (
          <p className="file-fine" role="status">
            <Icon name="check" size={15} weight={2} /> {word}
          </p>
        )}
        {changed && !wrong && changes.length > 0 && (
          <ul className="file-changes">
            {changes.slice(0, MOST).map((change) => (
              <li key={change}>{change}</li>
            ))}
            {changes.length > MOST && <li>{changes.length - MOST} more</li>}
          </ul>
        )}
        <div className="file-act">
          <button
            type="button"
            className="act main"
            disabled={!changed || wrong || state === 'checking' || state === 'busy'}
            onClick={apply}
          >
            Apply
          </button>
          {changed ? (
            <button type="button" className="act" onClick={() => setText(null)}>
              Reset
            </button>
          ) : (
            <>
              <CopyButton value={shown} label="Copy" />
              <button type="button" className="act" onClick={download}>
                Download
              </button>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
