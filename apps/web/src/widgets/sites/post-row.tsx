import { useMemo } from 'react';
import { useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { Task, type TaskProps } from '../../ui/act';
import { AppMark } from '../../ui/logo';
import { useSources } from '../source';

export type Post = ItemOf<'post'>;
const rank = ({ state }: Post) => (state === 'failed' ? 0 : state === 'succeeded' ? 2 : 1);
export function usePosts() {
  const { items, state } = useItems('post');
  const sources = useSources(items);
  const list = useMemo(
    () =>
      [...items].sort(
        (a, b) => rank(a) - rank(b) || (rank(a) === 2 ? b.publishAt - a.publishAt : a.publishAt - b.publishAt),
      ),
    [items],
  );
  const open = list.filter((post) => post.state !== 'succeeded');
  return { list, open, planned: open.filter((post) => post.state !== 'failed'), state, sources };
}
const markOf = ({ logo, network }: Post) =>
  logo ?? (/^(x|twitter)$/i.test(network) ? 'x-light' : network.toLowerCase().replaceAll(/\s+/g, '-'));
export function PostRow({
  post,
  from,
  size,
  full,
  ...rest
}: { post: Post; from?: string; size?: number; full?: boolean } & Pick<TaskProps, 'go' | 'ref' | 'act'>) {
  const format = useFormat();
  const failed = post.state === 'failed';
  const day = format.daysFrom(post.publishAt);
  const when = full
    ? `${format.day(post.publishAt)} at ${format.clock(post.publishAt)}`
    : day === 0
      ? `Today at ${format.clock(post.publishAt)}`
      : format.due(post.publishAt);
  return (
    <Task
      {...rest}
      lead={<AppMark name={markOf(post)} label={post.network} from={from} size={size} />}
      title={post.text || post.name}
      tone={failed ? 'bad' : post.state === 'succeeded' ? 'off' : undefined}
      note={failed ? (post.problem ?? 'Failed') : full ? `${post.network}, ${when}` : when}
    />
  );
}
