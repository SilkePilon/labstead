import type { Change, Restart, Setup, SetupAnswer, Variable } from '@labstead/sdk';
import { hostOf, machinesOf, memoryLimitOf, partsOf, reachOf, replicasOf } from './apps.ts';
import type { AppSpec } from './homes/types.ts';
import { volumeSize } from './storage.ts';
import { fileOf, imageOf, versionOf } from './versions.ts';
import { GB, GIB, MIB, type World } from './world.ts';

const restartNames: Record<Restart, string> = { always: 'unless-stopped', failure: 'on-failure', never: '"no"' };

const variablesOf = (world: World, spec: AppSpec): Variable[] =>
  world.store.get<Variable[]>(`variables:${spec.id}`)?.value ?? [
    ...Object.entries(spec.variables ?? {}).map(([name, value]) => ({ name, value })),
    ...(spec.secrets ?? []).map((name) => ({ name, secret: world.isCluster ? `${spec.id}-secrets` : '.env' })),
  ];

export function setupOf(world: World, spec: AppSpec): Setup {
  const memory = memoryLimitOf(world, spec);
  return {
    image: `${imageOf(spec.image)}:${world.store.get<string>(`image:${spec.id}`)?.value ?? versionOf(world, spec)}`,
    chart: spec.chart ? spec.chart.version : undefined,
    memory: memory === undefined ? null : memory * MIB,
    reserved:
      world.store.get<number | null>(`reserved:${spec.id}`)?.value ??
      (spec.memoryReserved ? spec.memoryReserved * MIB : null),
    cpu: world.store.get<number | null>(`cpu:${spec.id}`)?.value ?? spec.cpuLimit ?? null,
    wait: world.store.get<number | null>(`wait:${spec.id}`)?.value ?? (spec.parts ? 3 : null),
    replicas: replicasOf(world, spec),
    restart: world.store.get<Restart>(`restart:${spec.id}`)?.value ?? 'always',
    reach: reachOf(world, spec),
    machines: machinesOf(world, spec),
    storage: spec.volumes?.map(({ id, name, path }) => {
      const known = world.home.volumes.find((volume) => volume.id === id);
      return { id, name, path, size: known ? volumeSize(world, id) : undefined, grows: known?.grows ?? false };
    }),
    variables: variablesOf(world, spec),
  };
}

const size = (bytes: number, cluster: boolean) => {
  const whole = bytes % GIB === 0;
  const amount = whole ? bytes / GIB : Math.round(bytes / MIB);
  return cluster ? `${amount}${whole ? 'Gi' : 'Mi'}` : `${amount}${whole ? 'g' : 'm'}`;
};
const quote = (text: string) =>
  /^[\w./-]+$/.test(text) && !/^(\d+|true|false|yes|no)$/i.test(text) ? text : JSON.stringify(text);
const block = (lines: (string | false | undefined)[], depth: number) =>
  lines.filter((line) => typeof line === 'string').map((line) => `${' '.repeat(depth)}${line}`);

function composeText(world: World, spec: AppSpec, setup: Setup): string {
  const [main, ...others] = partsOf(spec);
  const variables = setup.variables ?? [];
  const host = hostOf(world, spec);
  const body = [
    `image: ${setup.image}`,
    `container_name: ${main!.id}`,
    `restart: ${restartNames[setup.restart ?? 'always']}`,
    setup.memory && `mem_limit: ${size(setup.memory, false)}`,
    setup.reserved && `mem_reservation: ${size(setup.reserved, false)}`,
    setup.cpu && `cpus: ${setup.cpu}`,
    'ports:',
    `  - "${spec.port}:${spec.port}"`,
    variables.length > 0 && 'environment:',
    ...variables.map(({ name, value, secret }) => `  ${name}: ${secret ? `\${${name}}` : quote(value ?? '')}`),
    setup.storage?.length && 'volumes:',
    ...(setup.storage ?? []).map(
      ({ id, path }) =>
        `  - ${world.home.volumes.find((volume) => volume.id === id)?.path ?? `/opt/appdata/${spec.id}`}:${path}`,
    ),
    setup.wait && 'healthcheck:',
    setup.wait && `  test: ["CMD", "curl", "-f", "http://localhost:${spec.port}"]`,
    setup.wait && '  interval: 30s',
    setup.wait && `  retries: ${setup.wait * 2}`,
    setup.reach !== 'local' && host && 'labels:',
    setup.reach !== 'local' &&
      host &&
      `  caddy: ${setup.reach === 'public' ? `${spec.host ?? spec.id}.example.com` : `${spec.host ?? spec.id}.home.example`}`,
    setup.reach !== 'local' && host && `  caddy.import: ${setup.reach}`,
  ];
  return [
    'services:',
    `  ${main!.id}:`,
    ...block(
      body.map((line) => line || undefined),
      4,
    ),
    ...others.flatMap((part) => [
      '',
      `  ${part.id}:`,
      `    image: ${imageOf(part.image ?? spec.image)}:${part.version ?? versionOf(world, spec)}`,
      `    container_name: ${part.id}`,
      '    restart: unless-stopped',
    ]),
    '',
  ].join('\n');
}

function manifestText(world: World, spec: AppSpec, setup: Setup): string {
  const limits = [setup.memory && `memory: ${size(setup.memory, true)}`, setup.cpu && `cpu: "${setup.cpu}"`].filter(
    Boolean,
  ) as string[];
  const variables = setup.variables ?? [];
  const space = spec.space ?? 'default';
  const everywhere = (setup.machines ?? []).length === world.home.machines.length;
  const spread = block(
    [
      `replicas: ${setup.replicas ?? 1}`,
      'selector:',
      `  matchLabels: { app: ${spec.id} }`,
      'template:',
      '  metadata:',
      `    labels: { app: ${spec.id} }`,
      '  spec:',
      `    restartPolicy: ${{ always: 'Always', failure: 'OnFailure', never: 'Never' }[setup.restart ?? 'always']}`,
      !everywhere && '    affinity:',
      !everywhere && `      hostnames: [${setup.machines?.join(', ')}]`,
      '    containers:',
      `      - name: ${partsOf(spec)[0]!.id}`,
      `        image: ${setup.image}`,
      '        ports:',
      `          - containerPort: ${spec.port}`,
      (limits.length > 0 || setup.reserved) && '        resources:',
      setup.reserved && `          requests: { memory: ${size(setup.reserved, true)} }`,
      limits.length > 0 && `          limits: { ${limits.join(', ')} }`,
      variables.length > 0 && '        env:',
      ...variables.flatMap(({ name, value, secret }) => [
        `          - name: ${name}`,
        secret
          ? `            valueFrom: { secretKeyRef: { name: ${secret}, key: ${name} } }`
          : `            value: ${quote(value ?? '')}`,
      ]),
      setup.wait && '        startupProbe:',
      setup.wait && `          tcpSocket: { port: ${spec.port} }`,
      setup.wait && `          failureThreshold: ${setup.wait * 6}`,
    ].map((line) => line || undefined),
    2,
  );
  const claims = (setup.storage ?? [])
    .filter(({ size: bytes }) => bytes)
    .flatMap(({ id, size: bytes }) => [
      '---',
      'apiVersion: v1',
      'kind: PersistentVolumeClaim',
      'metadata:',
      `  name: ${id}`,
      `  namespace: ${space}`,
      'spec:',
      '  accessModes: [ReadWriteOnce]',
      '  storageClassName: longhorn',
      `  resources: { requests: { storage: ${Math.round(bytes! / GB)}Gi } }`,
    ]);
  const ingress =
    setup.reach === 'local'
      ? []
      : [
          '---',
          'apiVersion: networking.k8s.io/v1',
          'kind: Ingress',
          'metadata:',
          `  name: ${spec.id}`,
          `  namespace: ${space}`,
          'spec:',
          `  ingressClassName: ${setup.reach === 'public' ? 'public' : 'private'}`,
          '  rules:',
          `    - host: ${spec.host ?? spec.id}.${setup.reach === 'public' ? 'example.com' : 'cluster.example'}`,
        ];
  return [
    'apiVersion: apps/v1',
    'kind: Deployment',
    'metadata:',
    `  name: ${spec.id}`,
    `  namespace: ${space}`,
    'spec:',
    ...spread,
    ...claims,
    ...ingress,
    '',
  ].join('\n');
}

export const textOf = (world: World, spec: AppSpec, setup = setupOf(world, spec)) =>
  (world.isCluster ? manifestText : composeText)(world, spec, setup);
export const savedText = (world: World, spec: AppSpec) =>
  world.store.get<string>(`file:${fileOf(world, spec)}`)?.value ?? textOf(world, spec);

export function readSetup(world: World, spec: AppSpec): SetupAnswer {
  const setup = setupOf(world, spec);
  const own = world.home.machines.filter(({ id }) => !world.home.platform.machines.includes(id));
  const needsStick = spec.id === 'homeassistant' && !world.isCluster;
  return {
    setup,
    locks: {
      ...(world.isCluster ? {} : { replicas: 'Docker runs one copy of this container' }),
      ...(spec.chart ? { image: 'The chart sets the image' } : {}),
    },
    machineLocks: {
      ...Object.fromEntries(own.map(({ id }) => [id, 'Does not run containers'])),
      ...(spec.id === 'immich'
        ? Object.fromEntries(
            world.home.machines.filter(({ arch }) => arch === 'arm64').map(({ id }) => [id, 'No build for arm64']),
          )
        : {}),
      ...(needsStick ? { pi: 'The Zigbee stick is in Mini PC' } : {}),
    },
    restarts: ['image', 'memory', 'reserved', 'cpu', 'wait', 'restart', 'machines', 'variables'],
    file: { path: fileOf(world, spec), repo: world.isCluster ? world.home.repo : undefined, line: 1 },
  };
}

const changedText = (world: World, spec: AppSpec, change: Partial<Setup>): string => {
  const before = setupOf(world, spec);
  const storage = before.storage?.map((one) => ({ ...one, ...change.storage?.find(({ id }) => id === one.id) }));
  const secrets = new Map(before.variables?.filter(({ secret }) => secret).map((one) => [one.name, one]));
  const variables =
    change.variables?.map((one) => (one.value === undefined ? (secrets.get(one.name) ?? one) : one)) ??
    before.variables;
  return textOf(world, spec, { ...before, ...change, storage, variables });
};
export const planSetup = (world: World, spec: AppSpec, change: Partial<Setup>): Change[] => {
  const before = textOf(world, spec);
  const after = changedText(world, spec, change);
  if (before === after) return [];
  return [
    { path: fileOf(world, spec), before, after, ...(world.isCluster ? { repo: world.home.repo, branch: 'main' } : {}) },
  ];
};

export const marksOf = (
  spec: AppSpec,
  change: Partial<Setup>,
): [key: string, value: number | string | null | string[] | Variable[]][] => [
  ...(change.memory === undefined
    ? []
    : [[`memory:${spec.id}`, change.memory === null ? null : change.memory / MIB] as [string, number | null]]),
  ...(change.reserved === undefined ? [] : [[`reserved:${spec.id}`, change.reserved] as [string, number | null]]),
  ...(change.cpu === undefined ? [] : [[`cpu:${spec.id}`, change.cpu] as [string, number | null]]),
  ...(change.wait === undefined ? [] : [[`wait:${spec.id}`, change.wait] as [string, number | null]]),
  ...(change.replicas === undefined ? [] : [[`replicas:${spec.id}`, change.replicas] as [string, number]]),
  ...(change.restart === undefined ? [] : [[`restart:${spec.id}`, change.restart] as [string, string]]),
  ...(change.reach === undefined ? [] : [[`reach:${spec.id}`, change.reach] as [string, string]]),
  ...(change.machines === undefined ? [] : [[`machines:${spec.id}`, change.machines] as [string, string[]]]),
  ...(change.variables === undefined ? [] : [[`variables:${spec.id}`, change.variables] as [string, Variable[]]]),
  ...(change.image === undefined ? [] : [[`image:${spec.id}`, change.image.split(':').at(-1)!] as [string, string]]),
  ...(change.storage ?? []).flatMap(({ id, size: bytes }) =>
    bytes ? [[`size:${id}`, bytes] as [string, number]] : [],
  ),
];
const names: Partial<Record<keyof Setup, string>> = {
  memory: 'memory limit',
  reserved: 'reserved memory',
  cpu: 'CPU limit',
  wait: 'health check',
  replicas: 'copies',
  restart: 'restart rule',
  reach: 'exposure',
  machines: 'machines',
  storage: 'storage',
  variables: 'variables',
  image: 'image',
};
export const describeSetup = (spec: AppSpec, change: Partial<Setup>) =>
  `Change ${Object.keys(change)
    .map((key) => names[key as keyof Setup] ?? key)
    .join(', ')} of ${spec.name}`;
