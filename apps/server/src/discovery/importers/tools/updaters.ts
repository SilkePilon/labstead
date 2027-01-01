import type { ImportedConnection } from '@labstead/sdk';
import { Draft } from '../build.ts';
import { channelFromAddress, channelNames } from '../channels.ts';
import { readYaml, rowOf, textOf, wordOf } from '../read/text.ts';
import type { Inputs, Tool } from '../types.ts';
import { readLabels } from './labels.ts';

const shared = { files: [] as Tool['files'] };

function withRules(inputs: Inputs, prefix: RegExp): Draft {
  const draft = new Draft();
  const containers = (inputs.containers ?? []).map((one) => ({
    ...one,
    labels: Object.fromEntries(Object.entries(one.labels).filter(([name]) => prefix.test(name))),
  }));
  draft.rules.push(...(readLabels({ containers, variables: {} }).rules ?? []));
  return draft;
}

export const watchtower: Tool = {
  ...shared,
  id: 'watchtower',
  name: 'Watchtower',
  logo: 'watchtower',
  about: 'Update rules and alert channels',
  images: ['containrrr/watchtower', 'nicholas-fedor/watchtower', 'nickfedor/watchtower', 'beatkind/watchtower'],
  read(inputs) {
    const draft = withRules(inputs, /^com\.centurylinklabs\.watchtower/);
    for (const address of (inputs.variables.WATCHTOWER_NOTIFICATION_URL ?? '').split(/[\s,]+/).filter(Boolean)) {
      const channel = channelFromAddress(address);
      if (channel) draft.connect(channel);
      else draft.skip(`Alerts through ${address.split(':')[0]}`);
    }
    const commands = (inputs.containers ?? []).filter(({ labels }) =>
      Object.keys(labels).some((name) => name.startsWith('com.centurylinklabs.watchtower.lifecycle.')),
    );
    for (const { name } of commands) draft.skip(`Commands around updates of ${name}`);
    return draft.done();
  },
};

const wudFields: Record<string, string> = {
  URL: 'address',
  TOPIC: 'topic',
  TOKEN: 'key',
  BOTTOKEN: 'key',
  CHATID: 'chat',
  USER: 'username',
  PASSWORD: 'password',
  AUTH_USER: 'username',
  AUTH_PASSWORD: 'password',
  AUTH_TOKEN: 'key',
};
export const wud: Tool = {
  ...shared,
  id: 'whats-up-docker',
  name: "What's Up Docker",
  logo: 'whats-up-docker',
  about: 'Update rules and alert channels',
  images: ['getwud/wud', 'fmartinou/whats-up-docker'],
  read(inputs) {
    const draft = withRules(inputs, /^wud\./);
    const found = new Map<string, ImportedConnection>();
    for (const [name, value] of Object.entries(inputs.variables)) {
      const [, type = '', title = '', field = ''] = /^WUD_TRIGGER_([A-Z]+)_([A-Z0-9]+)_(\w+)$/.exec(name) ?? [];
      const plugin = type.toLowerCase();
      if (!channelNames.has(plugin) || !wudFields[field]) continue;
      const known = found.get(`${type} ${title}`) ?? { plugin, name: title.toLowerCase(), fields: {} };
      known.fields[plugin === 'discord' || plugin === 'slack' ? 'webhook' : wudFields[field]!] = value;
      found.set(`${type} ${title}`, known);
    }
    for (const connection of found.values()) draft.connect(connection);
    return draft.done();
  },
};

const diunFields: Record<string, string> = {
  endpoint: 'address',
  topic: 'topic',
  token: 'key',
  webhookURL: 'webhook',
  username: 'username',
  password: 'password',
};
export const diun: Tool = {
  id: 'diun',
  name: 'Diun',
  logo: 'diun',
  about: 'Update rules and alert channels',
  images: ['crazymax/diun', 'crazy-max/diun'],
  files: [
    {
      name: 'diun.yml',
      what: 'Configuration',
      paths: ['/diun.yml', '/diun.yaml', '/etc/diun/diun.yml'],
      optional: true,
    },
  ],
  read(inputs) {
    const draft = withRules(inputs, /^diun\./);
    const config = rowOf(readYaml(textOf(inputs.files['diun.yml']), 'diun.yml'));
    for (const [type, value] of Object.entries(rowOf(config.notif))) {
      const row = rowOf(value);
      const fields = Object.entries(diunFields).flatMap(([from, to]) => {
        const word = wordOf(row[from]);
        return word ? [[to, word] as const] : [];
      });
      if (channelNames.has(type) && fields.length) draft.connect({ plugin: type, fields: Object.fromEntries(fields) });
      else draft.skip(`Alerts through ${type}`);
    }
    return draft.done();
  },
};
