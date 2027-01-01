import type { PluginEntry, PluginState } from '@labstead/protocol';
import type { Rule } from '@labstead/sdk';
import { useFormat } from '../format';
import { faultOf, run } from '../live/call';
import { Act } from '../ui/act';
import { Tabs } from '../ui/tabs';
import { accept, decline } from './Notices';
import { changePlugin } from './use-plugins';
import { and, publishers, readsOf, rightsOf } from './words';

const rules = [
  { value: 'allow', label: 'Allow', tone: '#7fd6a4' },
  { value: 'ask', label: 'Ask', tone: '#e5a95e' },
  { value: 'block', label: 'Block', tone: '#e05a65' },
];
export function Rights({
  plugin,
  state,
  ai,
  needs,
  onFault,
}: {
  plugin: PluginEntry;
  state?: PluginState;
  ai: boolean;
  needs?: PluginEntry;
  onFault: (text: string) => void;
}) {
  const format = useFormat();
  const set = (right: string, rule: Rule) =>
    changePlugin(plugin.id, { rights: { ...state?.rights, [right]: rule } }, () =>
      run('plugins.rights', { id: plugin.id, rights: { [right]: rule } }),
    ).then(
      () => onFault(''),
      (error) => onFault(faultOf(error)),
    );
  const reads = readsOf(plugin);
  const own = plugin.connect && plugin.connect.via !== 'none';
  const reach = [...(own ? ['own connection'] : []), ...plugin.reach];
  return (
    <>
      {state?.waiting && (
        <div className="notice plug-asks">
          <p>
            <b>
              {state.waiting.declined ? 'Declined with' : 'Requested by'} version {state.waiting.version}:
            </b>{' '}
            {and.format(state.waiting.rights) || 'No new permissions'}
            {state.waiting.declined && `. Version ${state.version} stays installed.`}
          </p>
          {!state.waiting.declined && (
            <Act id={`decline ${plugin.id}`} label="Decline" done="Declined" start={() => decline(plugin.id)} />
          )}
          <Act id={`accept ${plugin.id}`} label="Approve update" done="Approved" start={() => accept(plugin.id)} />
        </div>
      )}
      <ul className="plug-rights">
        {reads && (
          <li>
            <span className="text">
              <b>{reads}</b>
            </span>
            <span className="quiet">Required</span>
          </li>
        )}
        {rightsOf(plugin).map(({ id, name, what, rule }) => (
          <li key={id}>
            <span className="text">
              <b>{name}</b>
              {what && <span>{what}</span>}
            </span>
            <Tabs
              size="sm"
              label={name}
              options={rules}
              value={state?.rights[id] ?? rule}
              onValueChange={(next) => void set(id, next as Rule)}
            />
          </li>
        ))}
      </ul>
      <dl className="facts">
        <div>
          <dt>Network access</dt>
          <dd>{reach.length ? `${and.format(reach).replace(/^o/, 'O')} only` : 'None'}</dd>
        </div>
        <div>
          <dt>Isolation</dt>
          <dd>{state?.memory ? `Sandbox, ${format.memory(state.memory)}` : 'Sandbox'}</dd>
        </div>
        <div>
          <dt>Plugin access</dt>
          <dd>{needs ? `${needs.name} only` : 'None'}</dd>
        </div>
        <div>
          <dt>Publisher</dt>
          <dd>{publishers[plugin.from]}</dd>
        </div>
      </dl>
      {ai && <p className="note">AI clients are limited to these permissions for {plugin.name}.</p>}
    </>
  );
}
