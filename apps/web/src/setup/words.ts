import { useDoc } from '../live/hooks';
import { session, useInside } from '../live/session';
import { isLinked, useTargets } from '../plugins/target';
import { useCatalog, useStates } from '../plugins/use-plugins';
import { and, plural } from '../plugins/words';
import { useLab } from './Discovery';
import { useImports } from './Importing';
import { mainOf } from './Platform';
import { useStandard } from './standard';
import type { StepId } from './steps';
import { trip } from './trip';
import { choiceOf, gitName, useGitFirst, useUpdaters } from './Updates';

type Words = [title: string, note?: string];

function useAccount(): Words {
  const owner = useInside((boot) => boot.me.name, '');
  const code = session.use(({ boot }) => boot?.state === 'claim' && boot.code);
  const before = trip.use((now) => now.far) > 0;
  if (owner && before) return ['Owner account created', `Signed in as ${owner}`];
  return ['Create the owner account', code ? 'The setup code is in the log' : undefined];
}
function usePlatformWords(): Words {
  const discovery = useDoc('discovery');
  const seen = trip.use((now) => now.platformSeen);
  const main = seen && discovery ? mainOf(discovery.platforms, discovery.main) : undefined;
  if (!seen || !discovery) return ['Detecting the platform…'];
  if (!main) return ['No platform detected'];
  const others = discovery.platforms.filter(({ state, id }) => state === 'found' && id !== main.id);
  return [`${and.format([main.name, ...others.map(({ name }) => name)])} detected`];
}
function useDiscoveryWords(): Words {
  const { machines, apps, devices, looking } = useLab();
  const counts = [
    plural(machines.length, 'machine'),
    plural(apps.length, 'app'),
    ...(devices.length ? [plural(devices.length, 'service')] : []),
  ];
  const shown = trip.use((now) => now.appsSeen);
  const some = machines.length > 0 || apps.length > 0;
  if (looking || (some && !shown)) return ['Looking for machines and apps…'];
  return [some ? `${and.format(counts)} found` : 'Nothing found'];
}
function useImportWords(): Words {
  const offers = useImports();
  const names = offers.map(({ name }) => name);
  if (!names.length) return ['Nothing to import'];
  const shown = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names;
  return ['Import settings', `From ${and.format(shown)}`];
}
function usePluginWords(): Words {
  const states = useStates();
  const standard = useStandard();
  const on = useCatalog().filter(
    (plugin) => !plugin.assistant && (plugin.standard ? standard.isOn(plugin.id) : states.get(plugin.id)?.on),
  ).length;
  return ['Choose plugins', `${on} selected`];
}
function useKeyWords(): Words {
  const targets = useTargets();
  const left = targets.filter((target) => !isLinked(target)).length;
  if (left) return [`Connect ${plural(left, 'app')}`, 'Optional'];
  return [targets.length ? 'All apps connected' : 'No credentials required'];
}
function useUpdateWords(): Words {
  const { data, state } = useUpdaters();
  const git = useGitFirst();
  const asking = trip.use((now) => now.asking);
  const other = data?.find(({ active }) => active);
  const picked = trip.use((now) => now.updates);
  if (git.length) return [`Connect ${gitName(git)}`, 'To detect Renovate and Dependabot'];
  if (asking || state === 'loading') return ['Checking for update services…'];
  if (!other) return ['Choose an update method'];
  return [
    `${other.name} detected`,
    choiceOf(picked, other) === 'site' ? `${other.name} gets turned off` : 'Only one service can manage updates',
  ];
}
const useAssistantWords = (): Words => ['AI assistant'];
const usePageWords = (): Words => ['Choose pages'];

export const wordsOf: Record<StepId, () => Words> = {
  account: useAccount,
  platform: usePlatformWords,
  discovery: useDiscoveryWords,
  import: useImportWords,
  plugins: usePluginWords,
  credentials: useKeyWords,
  updates: useUpdateWords,
  assistant: useAssistantWords,
  pages: usePageWords,
};
