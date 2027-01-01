import { useFormat, useMinute } from '../../format';
import { spanOf } from '../../state/boards';
import { opener, Tasks } from '../../ui/act';
import type { FaceProps } from '../kit';
import { Big, Empty, Foot, Under } from '../parts';
import { SourceFace } from '../source';
import { PostRow, usePosts } from './post-row';

export default function Posts({ id, size }: FaceProps) {
  const format = useFormat();
  useMinute();
  const { open, planned, state, sources } = usePosts();
  const [w, h] = spanOf(size);
  const at = opener(id);
  const head = { icon: 'calendar', only: sources.only } as const;
  const next = planned[0];
  if (!open.length)
    return (
      <SourceFace {...head} title="Posts">
        {state !== 'loading' && <Empty>No scheduled posts</Empty>}
      </SourceFace>
    );
  if (w === 1)
    return next ? (
      <SourceFace {...head} title="Next post">
        <Big value={format.clock(next.publishAt)} size={36} />
        <Under>{next.text || next.name}</Under>
        <Foot left={format.day(next.publishAt)} />
      </SourceFace>
    ) : (
      <SourceFace {...head} title="Posts">
        <Big value={open.length} unit="failed" />
        <Under tone="bad">{open[0]!.problem ?? open[0]!.name}</Under>
      </SourceFace>
    );
  const count = h === 2 ? 5 : 2;
  return (
    <SourceFace {...head} title="Posts" aside={`${planned.length} scheduled`}>
      <Tasks rows={count}>
        {open.slice(0, count).map((post) => (
          <PostRow key={post.id} post={post} {...at(post.id, { name: 'posts' })} />
        ))}
      </Tasks>
    </SourceFace>
  );
}
