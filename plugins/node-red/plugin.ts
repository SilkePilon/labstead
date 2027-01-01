import { definePlugin, issue, workflow } from '@labstead/sdk';
import { hold, listen } from './src/comms.ts';
import { flowItems, type Node } from './src/flows.ts';
import { type FlowLab, fields, pageAt, signIn } from './src/options.ts';

interface Settings {
  version: string;
  user?: { permissions?: string | string[] };
}

const SETTLE = 3000;

let nodes: Node[] | undefined;
const readNodes = async (lab: FlowLab): Promise<Node[]> => {
  const all = await lab.get<Node[]>('/flows');
  return all.map(({ id, type, z, label, name, info, disabled, d }) => ({
    id,
    type,
    z,
    label,
    name,
    info,
    disabled,
    d,
  }));
};

async function turn(lab: FlowLab, id: string, disabled: boolean): Promise<void> {
  const path = `/flow/${encodeURIComponent(id)}`;
  const flow = await lab.get<Record<string, unknown>>(path);
  await lab.put(path, { ...flow, disabled });
  lab.refresh('flows');
}

export default definePlugin({
  id: 'node-red',
  name: 'Node-RED',
  what: 'Flows and nodes with a problem',
  about: 'Shows the flows of Node-RED with the nodes that lost their connection, and turns flows on and off.',
  group: 'Home',
  popular: 53,
  logo: 'node-red',
  provides: { workflow, issue },
  finds: {
    images: ['nodered/node-red', 'ghcr.io/node-red/node-red'],
    charts: ['node-red'],
    port: 1880,
    probe: { path: '/', contains: '<title>Node-RED' },
  },
  connect: {
    fields,
    session: signIn,
    guide: {
      get: 'Find password',
      steps: [
        'Open *settings.js* of Node-RED and look for *adminAuth*',
        'Use one of its users. With *permissions: "read"* it only shows flows',
        'Leave both fields empty when there is no *adminAuth*',
      ],
      access: 'Read only, or everything',
      docs: 'https://nodered.org/docs/user-guide/runtime/securing-node-red',
    },
    test: async (lab) => {
      const { version, user } = await lab.get<Settings>('/settings');
      const rights = [user?.permissions ?? '*'].flat();
      const mayWrite = rights.some((right) => right === '*' || right === 'flows.write' || right === 'write');
      return { name: 'Node-RED', version, ...(mayWrite ? {} : { cannot: ['enable', 'disable'] }) };
    },
  },
  watch: (lab) =>
    hold(lab, (comms) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      comms.onDeploy = () => lab.refresh('flows');
      comms.onStatus = () => {
        timer ??= setTimeout(() => {
          timer = undefined;
          if (nodes && comms.open) lab.publish({ ...flowItems(nodes, comms, pageAt(lab, '')) });
        }, SETTLE);
      };
      void comms.ended.finally(() => clearTimeout(timer)).catch(() => undefined);
    }),
  collect: {
    flows: {
      every: '5m',
      gives: ['workflow', 'issue'],
      run: async (lab) => {
        const [read, comms] = await Promise.all([readNodes(lab), listen(lab)]);
        nodes = read;
        return flowItems(read, comms, pageAt(lab, ''));
      },
    },
  },
  actions: {
    enable: { on: 'workflow', run: (lab, { item }) => turn(lab, item.id, false) },
    disable: { on: 'workflow', run: (lab, { item }) => turn(lab, item.id, true) },
  },
});
