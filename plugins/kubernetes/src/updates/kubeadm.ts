import { HostError } from '@labstead/sdk';
import type { AnyLab } from '../api/client.ts';
import { isServer } from '../read/distro.ts';
import { runDetached } from './k3s.ts';
import { eachNode } from './nodes.ts';
import type { Version } from './versions.ts';

const getFiles = (version: Version, arch: string, names: string[]) =>
  names.flatMap((name) => [
    `url=https://dl.k8s.io/release/${version.text}/bin/linux/${arch}/${name}`,
    `curl -fsSL -o "$work/${name}" "$url" || wget -q -O "$work/${name}" "$url"`,
    `want=$(curl -fsSL "$url.sha256" || wget -q -O - "$url.sha256"); have=$(sha256sum "$work/${name}" | cut -d ' ' -f 1)`,
    `[ "$want" = "$have" ] || { echo "The download of ${name} is damaged" >&2; exit 3; }`,
    `install -m 755 "$work/${name}" "$(command -v ${name} || echo /usr/bin/${name})"`,
  ]);

const start = `set -e
export LC_ALL=C DEBIAN_FRONTEND=noninteractive
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
how=files
if command -v dpkg >/dev/null 2>&1 && dpkg -S "$(command -v kubeadm)" >/dev/null 2>&1; then how=apt
elif command -v rpm >/dev/null 2>&1 && rpm -qf "$(command -v kubeadm)" >/dev/null 2>&1; then how=dnf; fi`;

const useRepo = ({ major, minor }: Version) => `if [ $how = apt ]; then
  sed -i -E 's#(pkgs\\.k8s\\.io/core:/stable:/)v[0-9]+\\.[0-9]+#\\1v${major}.${minor}#' /etc/apt/sources.list.d/*.list /etc/apt/sources.list.d/*.sources 2>/dev/null || true
  apt-get update -q
elif [ $how = dnf ]; then
  sed -i -E 's#(pkgs\\.k8s\\.io/core:/stable:/)v[0-9]+\\.[0-9]+#\\1v${major}.${minor}#' /etc/yum.repos.d/*.repo
fi`;

const install = (version: Version, arch: string, names: string[]) => {
  const plain = `${version.major}.${version.minor}.${version.patch}`;
  return `if [ $how = apt ]; then
  apt-mark unhold ${names.join(' ')} >/dev/null
  apt-get install -y -q --allow-downgrades ${names.map((name) => `'${name}=${plain}-*'`).join(' ')}
  apt-mark hold ${names.join(' ')} >/dev/null
elif [ $how = dnf ]; then
  dnf install -y ${names.map((name) => `'${name}-${plain}-*'`).join(' ')} --disableexcludes=kubernetes
else
${getFiles(version, arch, names)
  .map((line) => `  ${line}`)
  .join('\n')}
fi`;
};

export async function upgradeKubeadm(lab: AnyLab, version: Version): Promise<void> {
  let applied = false;
  await eachNode(lab, version, async (node) => {
    const server = isServer(node);
    lab.step(`${node.name}: kubeadm is being updated`);
    await runDetached(lab, node, [start, useRepo(version), install(version, node.arch, ['kubeadm'])].join('\n'));
    const first = server && !applied;
    lab.step(`${node.name}: ${server ? 'the control plane is being updated' : 'the configuration is being updated'}`);
    const command = first ? `kubeadm upgrade apply ${version.text} --yes` : 'kubeadm upgrade node';
    await runDetached(lab, node, `export KUBECONFIG=/etc/kubernetes/admin.conf; ${command}`);
    if (server) applied = true;
    lab.step(`${node.name}: the kubelet is being updated`);
    const restart = 'systemctl daemon-reload; systemctl restart kubelet';
    await runDetached(lab, node, [start, install(version, node.arch, ['kubelet', 'kubectl']), restart].join('\n'));
  });
}

export async function upgradeMicrok8s(lab: AnyLab, version: Version): Promise<void> {
  const channel = `${version.major}.${version.minor}/stable`;
  await eachNode(lab, version, async (node) => {
    await runDetached(
      lab,
      node,
      `set -e; kind=$(snap info microk8s | awk '/^tracking:/ {print $2}'); case "$kind" in *strict*) channel=${version.major}.${version.minor}-strict/stable ;; *) channel=${channel} ;; esac; snap refresh microk8s --channel="$channel"`,
    );
  });
}

const PLAN = '/apis/autopilot.k0sproject.io/v1beta2/plans/autopilot';
export async function upgradeK0s(lab: AnyLab, version: Version): Promise<void> {
  const url = (arch: string) =>
    `https://github.com/k0sproject/k0s/releases/download/${encodeURIComponent(version.text)}/k0s-${encodeURIComponent(version.text)}-${arch}`;
  await lab.delete(PLAN).catch(() => {});
  const nodes = { discovery: { selector: {} } };
  await lab.post('/apis/autopilot.k0sproject.io/v1beta2/plans', {
    apiVersion: 'autopilot.k0sproject.io/v1beta2',
    kind: 'Plan',
    metadata: { name: 'autopilot' },
    spec: {
      id: `labstead-${version.text}`,
      timestamp: String(Math.floor(Date.now() / 1000)),
      commands: [
        {
          k0supdate: {
            version: version.text,
            platforms: {
              'linux-amd64': { url: url('amd64') },
              'linux-arm64': { url: url('arm64') },
              'linux-arm': { url: url('arm') },
            },
            targets: { controllers: nodes, workers: nodes },
          },
        },
      ],
    },
  });
  for (let turn = 0; turn < 1000; turn++) {
    await lab.sleep(3000);
    const plan = await lab.get(PLAN).catch(() => undefined);
    const state = plan?.status?.state as string | undefined;
    if (state === 'Completed') return;
    if (state && !/^(Schedulable|SchedulableWait|NewPlan)$/.test(state))
      throw new HostError('service', `k0s stopped the update: ${state}`);
  }
  throw new HostError('timeout', 'k0s did not finish the update');
}
