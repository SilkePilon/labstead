import type { ImportedConnection } from '@labstead/sdk';
import { type Draft, given } from '../build.ts';
import { webAddress } from '../read/address.ts';
import { logoOf } from '../read/icon.ts';
import { isRow, type Row, rowOf, rowsOf, wordOf } from '../read/text.ts';

const drawnOnly = new Set(['customapi', 'iframe', 'docker', 'kubernetes', 'calendar', 'feed', 'mjpeg', 'stocks']);

export const widgetsOf = (service: Row): Row[] =>
  isRow(service.widget) ? [service.widget, ...rowsOf(service.widgets)] : rowsOf(service.widgets);

export function connectionOf(widget: Row, name: string): ImportedConnection | undefined {
  const type = wordOf(widget.type)?.toLowerCase();
  if (!type || drawnOnly.has(type)) return undefined;
  const { type: _type, url, key, token, username, password, fields: _fields, ...rest } = widget;
  const more = Object.entries(rest).flatMap(([field, value]) => {
    const word = wordOf(value);
    return word === undefined || typeof value === 'boolean' ? [] : [[field, word] as const];
  });
  const fields = given({
    address: webAddress(url),
    key: wordOf(key) ?? wordOf(token),
    username: wordOf(username),
    password: wordOf(password),
    ...Object.fromEntries(more),
  }) as Record<string, string>;
  return fields.address || fields.key ? { plugin: type, name, fields } : undefined;
}

export function addService(draft: Draft, name: string, service: Row, group: string, page: string | undefined): void {
  const address = webAddress(service.href);
  const widgets = widgetsOf(service);
  const inner = widgets.map((widget) => webAddress(widget.url)).find(Boolean);
  const container = wordOf(service.container);
  const link = draft.link(
    given({
      name,
      address: address ?? inner ?? '',
      logo: logoOf(service.icon),
      group,
      about: wordOf(service.description),
      inner,
      container,
    }),
  );
  if (page) draft.place(page, link.name);
  const site = webAddress(service.siteMonitor);
  if (site) draft.check(given({ name, target: site, type: 'http' as const, container }));
  const ping = wordOf(service.ping);
  if (ping)
    draft.check(
      given({ name, target: ping.replace(/^https?:\/\//, '').split('/')[0]!, type: 'ping' as const, container }),
    );
  for (const widget of widgets) {
    const connection = connectionOf(widget, name);
    if (connection) draft.connect(connection);
    else if (['customapi', 'iframe'].includes(String(rowOf(widget).type))) draft.skip(`Own widget of ${name}`);
  }
}
