import { useItems } from '../../live/hooks';
import type { FaceProps } from '../kit';
import { Empty, Face } from '../parts';
import { SceneButton } from './scene-button';

export default function Scenes({ size }: FaceProps) {
  const { items, state } = useItems('scene');
  return (
    <Face icon="sun" title="Scenes" aside={items.length || undefined}>
      {items.length ? (
        <ul className="actions">
          {items.slice(0, size === '2x2' ? 8 : 4).map((scene) => (
            <li key={scene.id}>
              <SceneButton scene={scene} />
            </li>
          ))}
        </ul>
      ) : (
        state !== 'loading' && <Empty>No scenes found</Empty>
      )}
    </Face>
  );
}
