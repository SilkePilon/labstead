import { Settle, Working } from '../../dither/busy';
import { useAction } from '../../live/action';
import type { ItemOf } from '../../live/kinds';
import { Icon, type IconName } from '../../ui/icon';
import { AppFace } from '../../ui/logo';
import { useOffers } from '../machines/lib';

export type Scene = ItemOf<'scene'>;
const guesses: [RegExp, IconName][] = [
  [/movie|film|cinema|tv/i, 'film'],
  [/night|sleep|bed/i, 'moon'],
  [/morning|wake|day|sun/i, 'sun'],
  [/\boff\b|leave|away/i, 'switch'],
  [/home|arrive/i, 'home'],
  [/\bdin|cook|kitchen/i, 'kitchen'],
  [/music|party/i, 'music'],
];
const iconOf = ({ name }: Scene): IconName => guesses.find(([words]) => words.test(name))?.[1] ?? 'bulb';
export function SceneButton({ scene }: { scene: Scene }) {
  const offer = useOffers(scene).get('run');
  const work = useAction('run', scene);
  const busy = work.phase === 'asking' || work.phase === 'busy' || work.phase === 'approval';
  const note = work.phase === 'failed' ? 'Failed' : work.phase === 'approval' ? 'Pending' : undefined;
  return (
    <>
      <button
        type="button"
        className="app-card action"
        aria-label={`Start ${scene.name}`}
        aria-busy={busy}
        disabled={!offer}
        title={work.fault}
        onClick={(event) => {
          event.stopPropagation();
          if (!busy) work.run();
        }}
      >
        {busy && <Working />}
        {work.phase === 'done' && <Settle since={work.since} />}
        {scene.logo ? <AppFace name={scene.logo} label={scene.name} /> : <Icon name={iconOf(scene)} size={22} />}
      </button>
      <span className="two-lines">{note ?? scene.name}</span>
    </>
  );
}
