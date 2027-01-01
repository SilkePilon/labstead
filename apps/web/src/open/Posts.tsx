import type { Ref } from 'react';
import { useMinute } from '../format';
import { ActionAct, Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { Logo } from '../ui/logo';
import { useOffers } from '../widgets/machines/lib';
import { type Post, PostRow, usePosts } from '../widgets/sites/post-row';
import { useMany } from './many';
import { RowMenu } from './row-menu';
import { Frame } from './Sheet';

function Row({ post, ref }: { post: Post; ref?: Ref<HTMLLIElement> }) {
  const publish = useOffers(post.state === 'succeeded' ? undefined : post).get('publish');
  return (
    <PostRow
      ref={ref}
      post={post}
      full
      act={
        <>
          {publish && <ActionAct action={publish} on={post} label={post.state === 'failed' ? 'Retry' : undefined} />}
          <RowMenu item={post} actions={['remove']} />
        </>
      }
    />
  );
}
export default function Posts() {
  useMinute();
  const { list, open, planned, state, sources } = usePosts();
  const many = useMany(list, 'posts', ({ name, text = '', network }) => `${name} ${text} ${network}`);
  const { only } = sources;
  const failed = open.length - planned.length;
  return (
    <Frame
      loading={state === 'loading'}
      lead={only?.logo ? <Logo name={only.logo} label={only.name} size={22} /> : <Icon name="calendar" size={18} />}
      title="Social posts"
      note={
        list.length ? (
          <>
            {planned.length} scheduled{failed > 0 && <span className="bad">, {failed} failed</span>}
          </>
        ) : undefined
      }
      bar={many.bar}
    >
      <Tasks open>
        {many.list.map((post) => (
          <Row key={post.id} post={post} />
        ))}
      </Tasks>
      {!list.length && state !== 'loading' && <p className="none">No scheduled posts</p>}
      {many.end}
    </Frame>
  );
}
