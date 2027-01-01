import { useRef } from 'react';
import { Button } from '../components/arc/button/button';
import { useFormat, useMinute } from '../format';
import { fileDiff } from '../lib/diff';
import { safeLink } from '../lib/safe-link';
import { useCall, useItem, useMe } from '../live/hooks';
import { type AnyItem, actionsFor } from '../live/kinds';
import type { View } from '../state/ui';
import { ActionAct, Chip } from '../ui/act';
import { Files } from '../ui/code';
import { Icon } from '../ui/icon';
import { sourceOf } from '../widgets/git/marks';
import { checkWords, type Pull } from '../widgets/git/Pulls';
import { Frame } from './Sheet';
import './git.css';

const AROUND = 3;
const words = { pending: 'Open', approved: 'Merged', declined: 'Closed' } as const;
export default function PullRequest({ id }: View) {
  const format = useFormat();
  useMinute();
  const me = useMe();
  const { item, state } = useItem('pullRequest', id);
  const last = useRef<Pull | undefined>(undefined);
  if (item) last.current = item;
  const pull = last.current;
  const repo = useItem('repo', pull?.repo).item;
  const pending = useCall('apps.setup', pull?.app ? { id: pull.app } : null).data?.pending;
  const word = (pull && sourceOf(pull)?.pulls) ?? 'pull request';
  if (!pull)
    return (
      <Frame loading={state === 'loading'} lead={<Icon name="pull" size={18} />} title="Pull request">
        <p className="none">{state === 'loading' ? 'Loading…' : 'This pull request is not open anymore'}</p>
      </Frame>
    );
  const gone = !item && state !== 'lost';
  const open = pull.state === 'pending' && !gone;
  const offers = open
    ? actionsFor(pull as unknown as AnyItem).filter(({ permission }) => me?.can[permission] !== 'block')
    : [];
  const merge = offers.find((action) => action.id === 'merge');
  const close = offers.find((action) => action.id === 'close');
  const files = pending?.pull?.link && pending.pull.link === pull.link ? pending.files : [];
  const link = safeLink(pull.link);
  const host = sourceOf(pull)?.name ?? 'the git server';
  const facts: [string, React.ReactNode][] = [
    ['Repository', repo?.name ?? pull.repo],
    ['Branch', pull.branch && (pull.into ? `${pull.branch} → ${pull.into}` : pull.branch)],
    ['Author', pull.author],
    ['Opened', pull.openedAt && format.ago(pull.openedAt)],
    [
      'Checks',
      pull.checks && (
        <span className={pull.checks === 'failed' ? 'bad' : undefined}>
          {pull.checks === 'running' ? 'Running' : pull.checks === 'passed' ? 'Passed' : 'Failed'}
        </span>
      ),
    ],
  ];
  return (
    <Frame
      lead={<Chip icon="pull" size={42} />}
      title={pull.name}
      note={
        gone
          ? 'Not open anymore'
          : word === 'merge request'
            ? `Merge request, ${words[pull.state]!.toLowerCase()}`
            : words[pull.state]
      }
      actions={
        link && (
          <Button size="sm" variant="secondary" onClick={() => window.open(link, '_blank', 'noopener')}>
            <Icon name="out" /> Open on {host}
          </Button>
        )
      }
      foot={
        (merge || close) && (
          <>
            {merge && <ActionAct action={{ ...merge, confirm: merge.confirm ?? 'yes' }} on={pull} main />}
            {close && <ActionAct action={{ ...close, confirm: close.confirm ?? 'yes' }} on={pull} />}
            <span className="grow" />
            <span className={pull.checks === 'failed' ? 'bad' : 'quiet'}>
              {pull.checks ? checkWords[pull.checks] : 'No checks'}
            </span>
          </>
        )
      }
    >
      <dl className="facts">
        {facts
          .filter(([, value]) => value)
          .map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
      {files.length > 0 && (
        <>
          <h3 className="sub">Files</h3>
          <Files files={files.map((file) => fileDiff(file))} full={files.map((file) => fileDiff(file, AROUND))} open />
        </>
      )}
    </Frame>
  );
}
