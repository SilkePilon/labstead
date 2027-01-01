import type { Found, PluginEntry, PluginState } from '@labstead/protocol';
import { run } from '../live/call';
import { renew } from '../live/session';
import { pushView } from '../state/ui';
import { Act, Go } from '../ui/act';
import { AppMark } from '../ui/logo';
import { PluginMark } from './Card';
import { useCatalog, useFresh, useStates } from './use-plugins';
import { and } from './words';

export const accept = async (id: string) => {
  await run('plugins.accept', { id, rights: {} });
  await renew();
};
const small = (text: string) => text.slice(0, 1).toLowerCase() + text.slice(1);
const asksFor = ({ length }: string[]) =>
  length ? `requests ${length === 1 ? 'a new permission' : 'new permissions'}:` : 'is ready.';
const rightsText = (rights: string[]) => (rights.length ? `${and.format(rights.map(small))}. ` : '');
export const decline = (id: string) => run('plugins.decline', { id });
function Asks({ plugin, waiting }: { plugin: PluginEntry; waiting: NonNullable<PluginState['waiting']> }) {
  return (
    <div className="notice plug-asks">
      <PluginMark plugin={plugin} size={36} />
      <p>
        <b>
          {plugin.name} {waiting.version} {asksFor(waiting.rights)}
        </b>{' '}
        {rightsText(waiting.rights)}The update requires approval.
      </p>
      <Act id={`decline ${plugin.id}`} label="Decline" done="Declined" start={() => decline(plugin.id)} />
      <Act id={`accept ${plugin.id}`} label="Approve update" done="Approved" start={() => accept(plugin.id)} />
    </div>
  );
}
function Fresh({ found }: { found: readonly Found[] }) {
  const [first] = found;
  return (
    <div className="notice plug-asks">
      <AppMark name={first!.logo} label={first!.name} size={36} />
      <p>
        <b>{found.length === 1 ? `${first!.name} found` : `${found.length} new apps found`}</b>{' '}
        {found.length === 1 ? 'Not connected yet' : and.format(found.slice(0, 4).map(({ name }) => name))}
      </p>
      <Act
        id={`ignore ${found.map(({ id }) => id).join()}`}
        label={found.length === 1 ? 'Ignore' : 'Ignore all'}
        done="Ignored"
        start={() => Promise.all(found.map(({ id }) => run('discovery.ignore', { id, ignored: true })))}
      />
      <Go label="Connect" run={() => pushView({ name: 'found' })} />
    </div>
  );
}
export function Notices() {
  const catalog = useCatalog();
  const states = useStates();
  const fresh = useFresh();
  const asking = catalog.filter(({ id }) => {
    const waiting = states.get(id)?.waiting;
    return waiting && !waiting.declined;
  });
  return (
    <>
      {asking.map((plugin) => (
        <Asks key={plugin.id} plugin={plugin} waiting={states.get(plugin.id)!.waiting!} />
      ))}
      {fresh.length > 0 && <Fresh found={fresh} />}
    </>
  );
}
