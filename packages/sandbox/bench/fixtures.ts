export const TYPICAL_BYTES = 60 * 1024;

export function typicalPlugin(): string {
  let code = '';
  for (let index = 0; code.length < TYPICAL_BYTES; index++) {
    code += `function shape${index}(list, options) {
  const rows = [];
  for (const item of list) {
    if (item.status?.phase === 'Running' && options.limit > ${index}) {
      rows.push({ name: item.metadata.name, rank: ${index}, label: \`\${item.metadata.namespace}/${index}\` });
    }
  }
  return rows.sort((a, b) => a.rank - b.rank);
}
shapes.push(shape${index});
`;
  }
  return `const shapes = [];
${code}
const row = (pod) => ({
  name: pod.metadata.name, namespace: pod.metadata.namespace, app: pod.metadata.labels.app, phase: pod.status.phase,
  node: pod.spec.nodeName, restarts: pod.status.containerStatuses.reduce((sum, one) => sum + one.restartCount, 0),
});
const list = (body) => body.items.map(row).sort((a, b) => b.restarts - a.restarts);
const FIELDS = ['items.*.metadata.name', 'items.*.metadata.namespace', 'items.*.metadata.labels.app', 'items.*.status.phase',
  'items.*.spec.nodeName', 'items.*.status.containerStatuses.*.restartCount'];
let pods;
export default {
  id: 'typical', shapes: shapes.length,
  echo: (value) => value,
  host: () => __host('nothing'),
  parse: async () => { const body = await __host('raw'); return body.items.length },
  async load() { pods = await __host('raw', []) },
  map: () => list(pods).length,
  rows: async (picked) => list(await __host('raw', [picked ? FIELDS : null])),
  async lines() { let count = 0; for await (const line of await __host('lines')) count += line.length; return count },
};`;
}

export function podList(count: number): string {
  const env = (size: number) =>
    Array.from({ length: size }, (_, index) => ({ name: `SETTING_${index}`, value: 'v'.repeat(30) }));
  const items = Array.from({ length: count }, (_, index) => ({
    metadata: {
      name: `web-${index}-7c9d8f6b5-x2x${index % 10}z`,
      namespace: `space-${index % 9}`,
      uid: `00000000-0000-4000-8000-${`${index}`.padStart(12, '0')}`,
      creationTimestamp: '2027-01-01T00:00:00Z',
      labels: { app: `web-${index % 40}`, 'app.kubernetes.io/name': 'web', 'pod-template-hash': '7c9d8f6b5' },
      annotations: { 'example.com/config': 'x'.repeat(900) },
      managedFields: Array.from({ length: 4 }, (_, owner) => ({
        manager: `manager-${owner}`,
        operation: 'Update',
        fieldsV1: { 'f:metadata': { 'f:labels': { 'f:app': {}, 'f:name': {} } }, 'f:spec': { 'f:containers': {} } },
      })),
    },
    spec: {
      nodeName: index % 2 ? 'mini' : 'nas',
      containers: [{ name: 'web', image: 'registry.example.com/web:1.2.3', env: env(24) }],
    },
    status: {
      phase: index % 30 ? 'Running' : 'Pending',
      conditions: ['Ready', 'Initialized', 'PodScheduled'].map((type) => ({
        type,
        status: 'True',
        lastTransitionTime: null,
      })),
      containerStatuses: [
        { name: 'web', restartCount: index % 5, ready: true, image: 'registry.example.com/web:1.2.3' },
      ],
    },
  }));
  return JSON.stringify({ kind: 'PodList', items });
}
