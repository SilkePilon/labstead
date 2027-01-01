import type { AppPlan, Variable } from '@labstead/sdk';
import type { Raw, Thing } from '../api/objects.ts';
import { writeBytes } from '../api/quantity.ts';
import type { Snapshot } from '../live/cluster.ts';
import { looksSecret } from '../read/secret.ts';
import { hasLoadBalancer, standardStorage, type WebHabit, webHabit } from './habits.ts';

type Service = AppPlan['services'][number];
export interface Made {
  name: string;
  things: Thing[];
}
export interface Manifests {
  files: Made[];
  secrets: Thing[];
  warnings: string[];
}

export const nameOf = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50) || 'app';

const thing = (
  apiVersion: string,
  kind: string,
  name: string,
  namespace: string | undefined,
  labels: Record<string, string>,
  rest: object,
): Thing =>
  ({
    apiVersion,
    kind,
    metadata: { name, ...(namespace ? { namespace } : {}), ...(Object.keys(labels).length > 0 ? { labels } : {}) },
    ...rest,
  }) as Thing;

const isSecret = ({ name, value, secret }: Variable) => secret !== undefined || looksSecret(name, value ?? '');

function probesOf({ health, ports = [] }: Service): object {
  const web = ports.find((port) => port.web) ?? ports.find(({ protocol }) => protocol !== 'udp');
  const port = health?.port ?? web?.inside;
  const action = health?.command
    ? { exec: { command: ['sh', '-c', health.command] } }
    : health?.path && port
      ? { httpGet: { path: health.path, port } }
      : port
        ? { tcpSocket: { port } }
        : undefined;
  return action
    ? {
        readinessProbe: { ...action, periodSeconds: 10, failureThreshold: 3 },
        ...(health
          ? { livenessProbe: { ...action, periodSeconds: 20, failureThreshold: 6, initialDelaySeconds: 60 } }
          : {}),
      }
    : {};
}

const sizeOf = (size: string | undefined) => (size && /^\d+(\.\d+)?[KMGT]i?$/.test(size) ? size : '5Gi');

export function makeManifests(plan: AppPlan, snapshot: Snapshot, machine: string | undefined): Manifests {
  const space = nameOf(plan.id);
  const habit = webHabit(snapshot);
  const warnings: string[] = [];
  const secrets: Thing[] = [];
  const files: Made[] = [{ name: 'namespace', things: [thing('v1', 'Namespace', space, undefined, {}, {})] }];
  const single = plan.services.length === 1;
  const storage = standardStorage(snapshot);
  const needsStorage = plan.services.some(({ volumes = [] }) => volumes.some(({ host }) => !host));
  if (needsStorage && !storage)
    warnings.push('The cluster has no default storage class, so the volumes stay empty until there is one');

  for (const service of plan.services) {
    const name = nameOf(service.name);
    const labels = {
      'app.kubernetes.io/name': name,
      'app.kubernetes.io/instance': space,
      'app.kubernetes.io/managed-by': 'labstead',
    };
    const match = { 'app.kubernetes.io/name': name, 'app.kubernetes.io/instance': space };
    const { ports = [], volumes = [], variables = [], devices = [] } = service;
    const things: Thing[] = [];
    const hidden = variables.filter((variable) => isSecret(variable) && variable.value);
    const secretName = single ? space : `${space}-${name}`;
    if (hidden.length > 0)
      secrets.push(
        thing('v1', 'Secret', secretName, space, labels, {
          type: 'Opaque',
          stringData: Object.fromEntries(hidden.map(({ name: key, value }) => [key, value!])),
        }),
      );

    const claims = volumes.filter(({ host }) => !host);
    const claimName = (volume: string) => nameOf(single ? volume : `${name}-${volume}`);
    for (const volume of claims)
      things.push(
        thing('v1', 'PersistentVolumeClaim', claimName(volume.name), space, labels, {
          spec: { accessModes: ['ReadWriteOnce'], resources: { requests: { storage: sizeOf(volume.size) } } },
        }),
      );
    const local = volumes.some(({ host }) => host) || devices.length > 0;
    if (local && !machine)
      warnings.push(`${service.name} uses a folder or device of a machine. Choose the machine first`);
    if (devices.length > 0) warnings.push(`${service.name} gets full access to its machine because it uses a device`);

    const [first = '', second] = (service.user ?? service.owner)?.split(':') ?? [];
    const numeric = /^\d+$/.test(first);
    const group = Number(/^\d+$/.test(second ?? '') ? second : first);
    const security: Raw = numeric
      ? !service.user
        ? { fsGroup: group }
        : {
            runAsUser: Number(first),
            ...(second && /^\d+$/.test(second)
              ? { runAsGroup: Number(second), fsGroup: Number(second) }
              : { fsGroup: Number(first) }),
          }
      : undefined;
    const shared = service.sharedMemory
      ? [{ name: 'shared-memory', emptyDir: { medium: 'Memory', sizeLimit: writeBytes(service.sharedMemory) } }]
      : [];
    const container = {
      name,
      image: service.image,
      ...(service.command ? { args: service.command } : {}),
      ...(variables.length > 0
        ? {
            env: variables
              .filter(({ value }) => value !== undefined && value !== '')
              .map((variable) =>
                hidden.includes(variable)
                  ? { name: variable.name, valueFrom: { secretKeyRef: { name: secretName, key: variable.name } } }
                  : { name: variable.name, value: variable.value! },
              ),
          }
        : {}),
      ...(ports.length > 0
        ? {
            ports: ports.map(({ inside, protocol }) => ({
              containerPort: inside,
              ...(protocol === 'udp' ? { protocol: 'UDP' } : {}),
            })),
          }
        : {}),
      ...(service.memory
        ? {
            resources: {
              requests: { memory: writeBytes(service.memory / 4) },
              limits: { memory: writeBytes(service.memory) },
            },
          }
        : {}),
      ...probesOf(service),
      ...(devices.length > 0
        ? { securityContext: { privileged: true } }
        : service.capabilities
          ? { securityContext: { capabilities: { add: service.capabilities } } }
          : {}),
      ...(volumes.length + devices.length + shared.length > 0
        ? {
            volumeMounts: [
              ...volumes.map(({ name: volume, path, readOnly }) => ({
                name: nameOf(volume),
                mountPath: path,
                ...(readOnly ? { readOnly } : {}),
              })),
              ...shared.map(({ name: volume }) => ({ name: volume, mountPath: '/dev/shm' })),
              ...devices.map((path, index) => ({ name: `device-${index + 1}`, mountPath: path })),
            ],
          }
        : {}),
    };
    things.push(
      thing('apps/v1', 'Deployment', name, space, labels, {
        spec: {
          replicas: 1,
          ...(volumes.length > 0 ? { strategy: { type: 'Recreate' } } : {}),
          selector: { matchLabels: match },
          template: {
            metadata: { labels: match },
            spec: {
              enableServiceLinks: false,
              ...(security ? { securityContext: security } : {}),
              ...(service.network === 'host' ? { hostNetwork: true, dnsPolicy: 'ClusterFirstWithHostNet' } : {}),
              ...(local && machine ? { nodeSelector: { 'kubernetes.io/hostname': machine } } : {}),
              containers: [container],
              ...(volumes.length + devices.length + shared.length > 0
                ? {
                    volumes: [
                      ...shared,
                      ...volumes.map((volume) => ({
                        name: nameOf(volume.name),
                        ...(volume.host
                          ? { hostPath: { path: volume.host, type: 'DirectoryOrCreate' } }
                          : { persistentVolumeClaim: { claimName: claimName(volume.name) } }),
                      })),
                      ...devices.map((path, index) => ({ name: `device-${index + 1}`, hostPath: { path } })),
                    ],
                  }
                : {}),
            },
          },
        },
      }),
    );
    const portName = ({ inside, web }: { inside: number; web?: boolean }) => (web ? 'http' : `port-${inside}`);
    if (ports.length > 0) {
      things.push(
        thing('v1', 'Service', name, space, labels, {
          spec: {
            selector: match,
            ports: ports.map((port) => ({
              name: portName(port),
              port: port.inside,
              targetPort: port.inside,
              ...(port.protocol === 'udp' ? { protocol: 'UDP' } : {}),
            })),
          },
        }),
      );
      const outside = ports.filter(({ outside: port, web }) => port !== undefined && (!web || !habit.source));
      if (outside.length > 0) {
        const balanced = hasLoadBalancer(snapshot);
        things.push(
          thing('v1', 'Service', `${name}-outside`, space, labels, {
            spec: {
              type: balanced ? 'LoadBalancer' : 'NodePort',
              selector: match,
              ports: outside.map((port) => ({
                name: portName(port),
                port: port.outside,
                targetPort: port.inside,
                ...(port.protocol === 'udp' ? { protocol: 'UDP' } : {}),
              })),
            },
          }),
        );
        if (!balanced)
          warnings.push(`The cluster chooses the outside port of ${service.name}, because it has no load balancer`);
      }
    }
    const web = ports.find((port) => port.web);
    if (web && habit.source) {
      const made = route(
        habit,
        single || service === plan.services.find((one) => one.ports?.some((port) => port.web))
          ? space
          : `${space}-${name}`,
        name,
        space,
        labels,
        web.inside,
      );
      if (made) things.push(made);
      else warnings.push('No address was made, because no other app shows which domain to use');
    }
    files.push({ name, things });
  }
  return { files, secrets, warnings: [...new Set(warnings)] };
}

function route(
  habit: WebHabit,
  label: string,
  service: string,
  space: string,
  labels: Record<string, string>,
  port: number,
): Thing | undefined {
  const tailnet = /tailscale/.test(habit.className ?? '');
  if (!habit.domain && !tailnet) return undefined;
  const host = tailnet ? label : `${label}.${habit.domain}`;
  const backend = { service: { name: service, port: { number: port } } };
  if (habit.source === 'HTTPRoute') {
    const parents = habit.parents.map((parent) => {
      const [namespace, name, sectionName] = parent.split('/');
      return { name, namespace, ...(sectionName ? { sectionName } : {}) };
    });
    return thing('gateway.networking.k8s.io/v1', 'HTTPRoute', service, space, labels, {
      spec: { parentRefs: parents, hostnames: [host], rules: [{ backendRefs: [{ name: service, port }] }] },
    });
  }
  if (habit.source === 'IngressRoute') {
    return thing('traefik.io/v1alpha1', 'IngressRoute', service, space, labels, {
      spec: {
        ...(habit.parents.length > 0 ? { entryPoints: habit.parents } : {}),
        routes: [{ kind: 'Rule', match: `Host(\`${host}\`)`, services: [{ name: service, port }] }],
        ...(habit.tls === 'none' ? {} : { tls: {} }),
      },
    });
  }
  const made = thing('networking.k8s.io/v1', 'Ingress', service, space, labels, {
    spec: {
      ...(habit.className ? { ingressClassName: habit.className } : {}),
      ...(habit.tls === 'none'
        ? {}
        : {
            tls: [{ hosts: [host], ...(habit.tls === 'secret' && !tailnet ? { secretName: `${service}-tls` } : {}) }],
          }),
      ...(tailnet
        ? { defaultBackend: backend }
        : { rules: [{ host, http: { paths: [{ path: '/', pathType: 'Prefix', backend }] } }] }),
    },
  });
  if (habit.issuer) made.metadata.annotations = habit.issuer;
  return made;
}
