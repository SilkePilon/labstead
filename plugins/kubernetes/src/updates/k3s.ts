import { HostError } from '@labstead/sdk';
import { PodOutput } from '../act/telling.ts';
import { type AnyLab, clear, find, listAll } from '../api/client.ts';
import { conditionOf, type Thing } from '../api/objects.ts';
import { pathOf, resources } from '../api/resources.ts';
import { besideNode, runOnce } from '../exec/node.ts';
import type { Node } from '../live/types.ts';
import { isServer } from '../read/distro.ts';
import { eachNode, patient } from './nodes.ts';
import type { Version } from './versions.ts';

type Family = 'k3s' | 'rke2';
const SPACE = 'kube-system';
const tagOf = ({ text }: Version) => text.replace('+', '-');

const jobFor = (family: Family, version: Version, node: Node, name: string) => ({
  apiVersion: 'batch/v1',
  kind: 'Job',
  metadata: {
    name,
    namespace: SPACE,
    labels: { 'app.kubernetes.io/name': 'labstead', 'app.kubernetes.io/component': 'upgrade' },
  },
  spec: {
    backoffLimit: 0,
    activeDeadlineSeconds: 900,
    ttlSecondsAfterFinished: 600,
    template: {
      metadata: { labels: { 'app.kubernetes.io/name': 'labstead', 'app.kubernetes.io/component': 'upgrade' } },
      spec: {
        nodeName: node.name,
        hostPID: true,
        hostIPC: true,
        hostNetwork: true,
        restartPolicy: 'Never',
        automountServiceAccountToken: false,
        tolerations: [{ operator: 'Exists' }],
        containers: [
          {
            name: 'upgrade',
            image: `rancher/${family}-upgrade:${tagOf(version)}`,
            args: ['upgrade'],
            securityContext: { privileged: true, capabilities: { add: ['CAP_SYS_BOOT'] } },
            volumeMounts: [{ name: 'host', mountPath: '/host' }],
          },
        ],
        volumes: [{ name: 'host', hostPath: { path: '/', type: 'Directory' } }],
      },
    },
  },
});

type Result = 'done' | 'noImage' | 'unfit';
const unfit = /fetch the \w+ binary path|No K3s pids|is not running on this server|multiple \w+ pids/i;
async function runJob(lab: AnyLab, family: Family, version: Version, node: Node): Promise<Result> {
  const name = `labstead-upgrade-${crypto.randomUUID().slice(0, 8)}`;
  const path = pathOf(resources.jobs, SPACE, name);
  await clear(lab.post(pathOf(resources.jobs, SPACE), jobFor(family, version, node, name)));
  const remove = () =>
    patient(lab, () => lab.delete(path, { query: { propagationPolicy: 'Background' } })).catch(() => {});
  try {
    return await watchJob(lab, name, node);
  } finally {
    await remove();
  }
}

async function watchJob(lab: AnyLab, name: string, node: Node): Promise<Result> {
  const podsOf = () => listAll(lab, resources.pods, { space: SPACE, labels: `batch.kubernetes.io/job-name=${name}` });
  const told = new PodOutput(lab);
  for (let turn = 0; turn < 400; turn++) {
    await lab.sleep(2000);
    const [job, pods] = await patient(lab, () => Promise.all([find(lab, resources.jobs, SPACE, name), podsOf()]));
    const ended = ['Complete', 'Failed'].some((type) => job && conditionOf(job, type)?.status === 'True');
    await told.read(SPACE, pods[0]?.metadata.name, ended);
    if (!job || conditionOf(job, 'Complete')?.status === 'True') return 'done';
    const waiting = pods.map(
      (pod: Thing) => pod.status?.containerStatuses?.[0]?.state?.waiting?.reason as string | undefined,
    );
    if (waiting.some((reason) => /ErrImage|ImagePull/.test(reason ?? ''))) return 'noImage';
    if (conditionOf(job, 'Failed')?.status !== 'True') continue;
    const output = told.text;
    if (unfit.test(output)) return 'unfit';
    const reason = output.split('\n').findLast((line) => /error/i.test(line) && !line.startsWith('+'));
    throw new HostError(
      'service',
      `${node.name}: ${reason?.replace(/^\[?ERROR\]?:?\s*/i, '').trim() || 'the upgrade job failed'}`,
    );
  }
  throw new HostError('timeout', `${node.name}: the upgrade job did not finish`);
}

const files = { amd64: 'k3s', arm64: 'k3s-arm64', arm: 'k3s-armhf' } as Record<string, string>;
const download = (url: string, to: string) =>
  `{ command -v curl >/dev/null && curl -fsSL -o ${to} '${url}'; } || wget -q -O ${to} '${url}'`;

const FOLDER = '/var/lib/rancher/k3s/labstead';
async function fetchK3s(lab: AnyLab, version: Version, node: Node): Promise<string> {
  const file = files[node.arch] ?? 'k3s';
  const base = `https://github.com/k3s-io/k3s/releases/download/${encodeURIComponent(version.text)}`;
  const sums = await lab.get<string>(`${base}/sha256sum-${node.arch}.txt`);
  const sum = sums
    .split('\n')
    .find((line) => line.trim().endsWith(` ${file}`))
    ?.trim()
    .split(/\s+/)[0];
  if (!sum) throw new HostError('missing', `There is no K3s ${version.text} for ${node.arch}`);
  const url = `${base}/${file}`;
  const check = (path: string) => `[ "$(sha256sum ${path} | cut -d ' ' -f 1)" = ${sum} ]`;
  const have = `mkdir -p ${FOLDER}; ${check(`${FOLDER}/k3s`)} 2>/dev/null || { ${download(url, `${FOLDER}/k3s`)}; } && ${check(`${FOLDER}/k3s`)}`;
  await runScript(lab, node, have).catch(async () => {
    const path = `/proc/1/root${FOLDER}/k3s`;
    await besideNode(
      lab,
      node.name,
      `wget -q -O ${path} '${url}' && ${check(path)} || { echo 'the download failed or is damaged' >&2; exit 3; }`,
    );
  });
  return `${FOLDER}/k3s`;
}

const installK3s = (from: string): string =>
  [
    'set -e',
    "pid=; for p in /proc/[0-9]*; do case \"$(readlink $p/exe 2>/dev/null)\" in */k3s|*'/k3s (deleted)') case \"$(tr '\\0' ' ' < $p/cmdline)\" in *'k3s server'*|*'k3s agent'*) pid=${p#/proc/}; break ;; esac ;; esac; done",
    '[ -n "$pid" ] || { echo "K3s does not run on this machine" >&2; exit 5; }',
    "bin=$(tr '\\0' '\\n' < /proc/$pid/cmdline | head -n 1 | cut -d ' ' -f 1)",
    'case "$bin" in /*) ;; *) bin=$(command -v k3s || echo /bin/k3s) ;; esac',
    `trap 'rm -rf ${FOLDER}' EXIT`,
    `cp ${from} "$bin.new"; chmod 755 "$bin.new"; "$bin.new" --version >/dev/null`,
    'if command -v chcon >/dev/null 2>&1; then chcon --reference="$bin" "$bin.new" 2>/dev/null || true; fi',
    'mv -f "$bin.new" "$bin"',
    '(sleep 1; if [ -d /run/systemd/system ]; then for s in k3s k3s-agent; do systemctl is-active --quiet $s && systemctl restart --no-block $s; done; elif command -v rc-service >/dev/null 2>&1; then for s in k3s k3s-agent; do rc-service -e $s && rc-service $s restart; done; else kill -TERM $pid; fi) >/dev/null 2>&1 &',
  ].join('\n');

function rke2Script(version: Version, server: boolean): string {
  const type = server ? 'server' : 'agent';
  return [
    'set -e',
    'work=$(mktemp -d); trap \'rm -rf "$work"\' EXIT',
    download('https://get.rke2.io', '"$work/install.sh"'),
    `INSTALL_RKE2_VERSION='${version.text}' INSTALL_RKE2_TYPE='${type}' sh "$work/install.sh"`,
    `systemctl daemon-reload; systemctl restart --no-block rke2-${type}`,
  ].join('\n');
}

const last = (text: string) => text.trim().split('\n').at(-1) ?? '';

export async function runScript(lab: AnyLab, node: Node, script: string): Promise<string> {
  const { code, out, err } = await runOnce(lab, node.name, script, { timeout: '20m' });
  lab.print(out);
  lab.print(err);
  if (code !== 0)
    throw new HostError('service', `${node.name}: ${last(err) || `the script stopped with code ${code}`}`);
  return out;
}

const RUNS = '/var/tmp/labstead';
export async function runDetached(lab: AnyLab, node: Node, script: string, limit = 2_700_000): Promise<void> {
  const base = `${RUNS}/${crypto.randomUUID().slice(0, 8)}`;
  const start = `mkdir -p ${RUNS}; cat > ${base}.sh; nohup sh -c 'sh ${base}.sh > ${base}.log 2>&1; echo $? > ${base}.code' >/dev/null 2>&1 </dev/null &`;
  const started = await runOnce(lab, node.name, start, { input: script });
  if (started.code !== 0) throw new HostError('service', `${node.name}: ${last(started.err)}`);
  const startedAt = Date.now();
  const said: string[] = [];
  while (Date.now() - startedAt < limit) {
    await lab.sleep(4000);
    const look = `if [ -s ${base}.code ]; then cat ${base}.code; else echo busy; fi; tail -n +${said.length + 1} ${base}.log`;
    const answer = await runOnce(lab, node.name, look, { timeout: '20s' }).catch(() => undefined);
    const [state = 'busy', ...lines] = answer?.out.split('\n') ?? [];
    if (answer?.code !== 0) continue;
    if (lines.at(-1) === '' || state === 'busy') lines.pop();
    if (lines.length > 0) lab.print(lines.join('\n'));
    said.push(...lines);
    if (state === 'busy') continue;
    if (state === '0') {
      await runOnce(lab, node.name, `rm -f ${base}.*`).catch(() => {});
      return;
    }
    const problem = said.slice(-40).findLast((line) => /error|fatal/i.test(line)) ?? last(said.join('\n'));
    throw new HostError('service', `${node.name}: ${problem}. The whole output is in ${base}.log on that machine`);
  }
  throw new HostError('timeout', `${node.name}: the update still runs. Its output is in ${base}.log on that machine`);
}

const PLANS = ['labstead-server', 'labstead-agent'] as const;
async function controller(lab: AnyLab): Promise<string | undefined> {
  const list = await listAll(lab, resources.deployments, { labels: '' }).catch(() => []);
  return list.find(({ metadata, status }) => metadata.name === 'system-upgrade-controller' && status?.readyReplicas > 0)
    ?.metadata.namespace;
}

async function withController(
  lab: AnyLab,
  family: Family,
  version: Version,
  space: string,
  moves: boolean,
): Promise<void> {
  const selector = (server: boolean) => ({
    matchExpressions: [
      {
        key: 'node-role.kubernetes.io/control-plane',
        operator: server ? 'In' : 'DoesNotExist',
        ...(server ? { values: ['true'] } : {}),
      },
    ],
  });
  const plan = (name: string, server: boolean) => ({
    apiVersion: 'upgrade.cattle.io/v1',
    kind: 'Plan',
    metadata: { name, namespace: space },
    spec: {
      concurrency: 1,
      cordon: true,
      ...(moves ? { drain: { force: true, deleteEmptydirData: true, ignoreDaemonSets: true } } : {}),
      nodeSelector: selector(server),
      serviceAccountName: 'system-upgrade',
      tolerations: [{ operator: 'Exists' }],
      upgrade: { image: `rancher/${family}-upgrade` },
      version: version.text,
      ...(server ? {} : { prepare: { image: `rancher/${family}-upgrade`, args: ['prepare', PLANS[0]] } }),
    },
  });
  const drop = () =>
    Promise.all(
      PLANS.map((name) => patient(lab, () => lab.delete(pathOf(resources.plans, space, name))).catch(() => {})),
    );
  await drop();
  for (const [index, name] of PLANS.entries())
    await clear(lab.post(pathOf(resources.plans, space), plan(name, index === 0)));
  lab.step('The System Upgrade Controller has started…');
  const startedAt = Date.now();
  let said = -1;
  try {
    while (Date.now() - startedAt < 3_300_000) {
      await lab.sleep(5000);
      const nodes = await patient(lab, () => listAll(lab, resources.nodes));
      const done = nodes.filter(
        (node) =>
          node.status?.nodeInfo?.kubeletVersion === version.text &&
          conditionOf(node, 'Ready')?.status === 'True' &&
          !node.spec?.unschedulable,
      );
      if (done.length !== said) {
        const text = `${done.length} of ${nodes.length} machines run ${version.text}`;
        lab.print(text);
        lab.step(text, done.length / nodes.length);
      }
      said = done.length;
      if (done.length === nodes.length) return;
      const jobs = await patient(lab, () =>
        listAll(lab, resources.jobs, { space, labels: 'upgrade.cattle.io/controller=system-upgrade-controller' }),
      );
      const failed = jobs.find(
        (job) =>
          conditionOf(job, 'Failed')?.status === 'True' &&
          Date.parse(job.metadata.creationTimestamp ?? '') >= startedAt - 5000,
      );
      if (failed)
        throw new HostError(
          'service',
          `${failed.metadata.labels?.['upgrade.cattle.io/node'] ?? 'A machine'}: the upgrade job failed`,
        );
    }
    throw new HostError('timeout', 'The System Upgrade Controller did not finish within an hour');
  } finally {
    await drop();
  }
}

export async function upgradeRancher(lab: AnyLab, family: Family, version: Version, moves: boolean): Promise<void> {
  const space = await controller(lab);
  if (space) {
    await withController(lab, family, version, space, moves);
    return;
  }
  let image = true;
  await eachNode(lab, version, async (node) => {
    const result = image ? await runJob(lab, family, version, node) : 'unfit';
    if (result === 'done') return;
    if (result === 'noImage')
      lab.note('The upgrade image cannot be downloaded, so the program itself is installed from GitHub');
    image = false;
    if (family === 'k3s') await runScript(lab, node, installK3s(await fetchK3s(lab, version, node)));
    else await runDetached(lab, node, rke2Script(version, isServer(node)));
  });
}
