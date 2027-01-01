import type { Issue } from '@labstead/protocol';
import { useItem, useMe } from '../live/hooks';
import { type AnyItem, actionsFor, kindOf } from '../live/kinds';
import { readView } from '../state/address';
import type { View } from '../state/ui';
import { ActionAct, Chip, Go } from '../ui/act';
import { isIcon } from '../ui/icon';
import { AppMark } from '../ui/logo';
import { ItemMark } from '../ui/mark';
import { useSources } from '../widgets/source';

export function viewOfIssue(issue: Issue): View {
  const view = issue.opens ? readView(issue.opens.replace(/^#/, '')) : null;
  if (view) return view;
  if (issue.tone === 'bad' && issue.kind === 'app' && issue.on) return { name: 'fix', id: issue.id };
  return issue.kind && issue.on ? { name: issue.kind, id: issue.on } : { name: 'needs' };
}

export function IssueMark({ issue, from, size = 36 }: { issue: Issue; from?: string; size?: number }) {
  const own = useItem(issue.kind ?? '', issue.on).item as AnyItem | undefined;
  const app = useItem('app', own?.logo ? undefined : (issue.app ?? own?.app)).item as AnyItem | undefined;
  const source = useSources([]).of({ from: own?.from ?? [] });
  const shown = own?.logo || own?.kind === 'machine' ? own : (app ?? own);
  if (shown === own && !own?.logo && own?.kind !== 'machine' && source?.logo)
    return <AppMark name={source.logo} label={source.name} size={size} from={from} />;
  if (shown) return <ItemMark item={shown} size={size} from={from} />;
  const icon = issue.kind ? kindOf(issue.kind)?.icon : undefined;
  return <Chip icon={isIcon(icon) ? icon : 'bell'} size={size} from={from} />;
}

export function IssueAct({ issue, go }: { issue: Issue; go: () => void }) {
  const { item } = useItem(issue.kind ?? '', issue.on);
  const can = useMe()?.can;
  const { fix } = issue;
  if (!fix) return <Go label="Review" run={go} />;
  const offer = item && actionsFor(item as AnyItem).find((action) => action.id === fix.action);
  if (offer && can?.[offer.permission] === 'block') return <Go label="Review" run={go} />;
  return (
    <ActionAct
      action={offer ?? { id: fix.action, name: fix.label }}
      label={fix.label}
      on={issue.kind && issue.on ? { kind: issue.kind, id: issue.on } : undefined}
      input={fix.input}
      main={issue.tone === 'bad'}
    />
  );
}
