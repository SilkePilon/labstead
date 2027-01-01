import { Draft, given } from '../build.ts';
import { isOwnHost, webAddress } from '../read/address.ts';
import { logoOf } from '../read/icon.ts';
import { isOn, numberOf, type Row, readJson, rowOf, rowsOf, textOf, wordOf } from '../read/text.ts';
import { type Tool, Unreadable } from '../types.ts';

function credentialsOf(type: string, integration: Row): Record<string, string | undefined> {
  const values = Object.fromEntries(
    rowsOf(integration.properties).map(({ field, value }) => [String(field), wordOf(value)]),
  );
  const [, user, secret] = type === 'proxmox' ? (/^(.+@.+!.+?)=(.+)$/.exec(values.apiKey ?? '') ?? []) : [];
  return user
    ? { username: user, key: secret }
    : { key: values.apiKey, username: values.username, password: values.password };
}

export const homarrOld: Tool = {
  id: 'homarr-old',
  name: 'Homarr before version 1',
  logo: 'homarr',
  about: 'Apps, keys and checks',
  images: ['ajnart/homarr'],
  files: [{ name: 'default.json', what: 'Board', paths: ['/app/data/configs/default.json'] }],
  read({ files }) {
    const draft = new Draft();
    const boards = Object.entries(files).filter(([name]) => name.endsWith('.json'));
    if (!boards.length) throw new Unreadable('There is no board in these files');
    for (const [name, data] of boards) {
      const board = rowOf(readJson(textOf(data), name));
      const custom = rowOf(rowOf(board.settings).customization);
      const page = wordOf(custom.pageTitle) ?? wordOf(rowOf(board.configProperties).name) ?? 'Homarr';
      const groups = new Map(
        [...rowsOf(board.categories), ...rowsOf(board.wrappers)].map(({ id, name: title, position }) => [
          id,
          { title: wordOf(title), at: numberOf(position) ?? 0 },
        ]),
      );
      const placed = rowsOf(board.apps).map((app) => {
        const area = rowOf(rowOf(app.area).properties);
        const spot = rowOf(rowOf(rowOf(app.shape).lg).location);
        const group = groups.get(area.id);
        return { app, group: group?.title, at: [group?.at ?? 0, numberOf(spot.y) ?? 0, numberOf(spot.x) ?? 0] };
      });
      placed.sort((a, b) => a.at[0]! - b.at[0]! || a.at[1]! - b.at[1]! || a.at[2]! - b.at[2]!);
      for (const { app, group } of placed) {
        const inner = webAddress(app.url);
        const behaviour = rowOf(app.behaviour);
        const title = wordOf(app.name) ?? 'App';
        const link = draft.link(
          given({
            name: title,
            address: webAddress(behaviour.externalUrl) ?? inner ?? '',
            logo: logoOf(rowOf(app.appearance).iconUrl),
            about: wordOf(behaviour.tooltipDescription),
            group,
            inner,
          }),
        );
        draft.place(page, link.name);
        const network = rowOf(app.network);
        if (inner && isOn(network.enabledStatusChecker))
          draft.check({
            name: title,
            target: inner,
            type: 'http',
            ...(Array.isArray(network.statusCodes) ? { statuses: network.statusCodes.map(String) } : {}),
          });
        const integration = rowOf(app.integration);
        const type = wordOf(integration.type);
        if (type && inner && !isOwnHost(inner))
          draft.connect({
            plugin: type.toLowerCase(),
            name: title,
            fields: given({ address: inner, ...credentialsOf(type, integration) }) as Record<string, string>,
          });
      }
    }
    return draft.done();
  },
};
