import type { ImportedCheck } from '@labstead/sdk';
import { Draft, given } from '../build.ts';
import { channelOf } from '../channels.ts';
import { webAddress } from '../read/address.ts';
import { openTables } from '../read/sqlite.ts';
import { isOn, numberOf, type Row, readJson, rowOf, wordOf, wordsOf } from '../read/text.ts';
import type { Tool } from '../types.ts';

const json = (value: unknown, name: string) => readJson(wordOf(value), name);

function targetOf(monitor: Row): Pick<ImportedCheck, 'target' | 'type' | 'container'> | undefined {
  const host = wordOf(monitor.hostname);
  const port = numberOf(monitor.port);
  switch (monitor.type) {
    case 'http':
    case 'keyword':
    case 'json-query': {
      const target = webAddress(monitor.url);
      return target ? { target, type: 'http' } : undefined;
    }
    case 'port':
      return host && port ? { target: `${host}:${port}`, type: 'tcp' } : undefined;
    case 'ping':
      return host ? { target: host, type: 'ping' } : undefined;
    case 'dns':
      return host ? { target: host, type: 'dns' } : undefined;
    case 'docker': {
      const container = wordOf(monitor.docker_container);
      return container ? { target: container, type: 'container', container } : undefined;
    }
    default:
      return undefined;
  }
}

export const uptimeKuma: Tool = {
  id: 'uptime-kuma',
  name: 'Uptime Kuma',
  logo: 'uptime-kuma',
  about: 'Checks and alert channels',
  images: ['louislam/uptime-kuma'],
  files: [{ name: 'kuma.db', what: 'Database', paths: ['/app/data/kuma.db'], beside: ['-wal'] }],
  read: ({ files }) =>
    openTables({ main: files['kuma.db'], wal: files['kuma.db-wal'] }, 'kuma.db', (tables) => {
      const draft = new Draft();
      const reversed: string[] = [];
      for (const monitor of tables.rows('monitor')) {
        const name = wordOf(monitor.name) ?? 'Check';
        if (monitor.type === 'group') continue;
        const target = targetOf(monitor);
        if (!target)
          draft.skip(
            monitor.type === 'push'
              ? `${name}: the job has to call a new address`
              : `${name}: ${wordOf(monitor.type) ?? 'unknown'} checks`,
          );
        else if (isOn(monitor.upside_down)) reversed.push(name);
        else
          draft.check(
            given({
              name,
              ...target,
              every: numberOf(monitor.interval),
              paused: isOn(monitor.active) ? undefined : true,
              statuses: target.type === 'http' ? wordsOf(json(monitor.accepted_statuscodes_json, name)) : undefined,
              contains: isOn(monitor.invert_keyword) ? undefined : wordOf(monitor.keyword),
            }),
          );
      }
      for (const name of reversed) draft.skip(`${name}: a check that should fail`);
      for (const notification of tables.rows('notification')) {
        const config = rowOf(json(notification.config, 'notification'));
        const name = wordOf(notification.name);
        const channel = channelOf(wordOf(config.type) ?? '', name, config);
        if (channel) draft.connect(channel);
        else draft.skip(`Alerts through ${wordOf(config.type) ?? name}`);
      }
      if (tables.rows('status_page').length) draft.skip('Status pages');
      if (tables.rows('maintenance').length) draft.skip('Maintenance times');
      return draft.done();
    }),
};
