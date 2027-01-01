import type { UpdateType } from '@labstead/protocol';

export interface Signals {
  image?: RegExp;
  quiet?: { name: string; value: RegExp }[];
  needs?: RegExp;
  files?: string[];
  inFolder?: string[];
  branch?: RegExp;
  question?: boolean;
  machine?: { check: string; active: RegExp; off: string; on: string };
}
export interface UpdaterKind {
  id: string;
  name: string;
  logo?: string;
  covers: UpdateType[];
  signals: Signals;
  schedule?: string[];
  file?: 'renovate' | 'dependabot';
}

const yes = /^(1|true|yes|on)$/i;
const unit = (name: string, { also = '', active }: { also?: string; active?: RegExp } = {}): Signals => ({
  machine: {
    check: `[ "$(systemctl is-enabled ${name} 2>/dev/null)" = enabled ] && echo "enabled ${name}"; ${also}true`,
    active: active ?? new RegExp(`^enabled ${name.replaceAll('.', '\\.')}$`, 'm'),
    off: `systemctl disable --now ${name}`,
    on: `systemctl enable --now ${name}`,
  },
});

export const updaters: UpdaterKind[] = [
  {
    id: 'renovate',
    name: 'Renovate',
    logo: 'renovate',
    covers: ['app', 'chart'],
    file: 'renovate',
    signals: {
      image: /(^|\/)renovate(\/|$)/,
      files: [
        'renovate.json',
        'renovate.jsonc',
        'renovate.json5',
        '.renovaterc',
        '.renovaterc.json',
        '.renovaterc.jsonc',
        '.renovaterc.json5',
      ],
      inFolder: ['renovate.json', 'renovate.jsonc', 'renovate.json5'],
      branch: /^renovate\//,
    },
  },
  {
    id: 'dependabot',
    name: 'Dependabot',
    logo: 'dependabot',
    covers: ['app', 'chart'],
    file: 'dependabot',
    signals: {
      image: /(^|\/)dependabot-gitlab(\/|$)/,
      files: [],
      inFolder: ['dependabot.yml', 'dependabot.yaml'],
      branch: /^dependabot[/-]/,
    },
  },
  {
    id: 'watchtower',
    name: 'Watchtower',
    logo: 'watchtower',
    covers: ['app'],
    signals: { image: /(^|\/)watchtower$/, quiet: [{ name: 'WATCHTOWER_MONITOR_ONLY', value: yes }] },
    schedule: ['WATCHTOWER_SCHEDULE', 'WATCHTOWER_POLL_INTERVAL'],
  },
  {
    id: 'whats-up-docker',
    name: 'What’s Up Docker',
    logo: 'whats-up-docker',
    covers: ['app'],
    signals: { image: /(^|\/)(wud|whats-up-docker)$/, needs: /^WUD_TRIGGER_(DOCKER|DOCKERCOMPOSE)_/ },
  },
  {
    id: 'komodo',
    name: 'Komodo',
    logo: 'komodo',
    covers: ['app'],
    signals: { image: /(^|\/)komodo(-core)?$/, question: true },
  },
  {
    id: 'portainer',
    name: 'Portainer',
    logo: 'portainer',
    covers: ['app'],
    signals: { image: /(^|\/)portainer(-ce|-ee)?$/, question: true },
  },
  {
    id: 'keel',
    name: 'Keel',
    logo: 'keel',
    covers: ['app', 'chart'],
    signals: { image: /(^|\/)keel(hq\/keel)?$/ },
  },
  {
    id: 'argocd-image-updater',
    name: 'Argo CD Image Updater',
    logo: 'argo-cd',
    covers: ['app'],
    signals: { image: /(^|\/)argocd-image-updater$/ },
  },
  {
    id: 'flux',
    name: 'Flux image automation',
    logo: 'flux',
    covers: ['app'],
    signals: { image: /(^|\/)image-automation-controller$/ },
  },
  {
    id: 'system-upgrade-controller',
    name: 'System Upgrade Controller',
    logo: 'rancher',
    covers: ['platform'],
    signals: { image: /(^|\/)system-upgrade-controller$/ },
  },
  {
    id: 'unattended-upgrades',
    name: 'Unattended Upgrades',
    logo: 'debian-linux',
    covers: ['packages'],
    signals: {
      machine: {
        check:
          'if [ -x /usr/bin/unattended-upgrade ] && command -v apt-config >/dev/null; then apt-config dump APT::Periodic::Unattended-Upgrade; systemctl is-enabled apt-daily-upgrade.timer; fi 2>/dev/null; true',
        active: /Unattended-Upgrade\s+"(?!0")[^"]+"[\s\S]*^enabled$/m,
        off: 'systemctl disable --now apt-daily-upgrade.timer',
        on: 'systemctl enable --now apt-daily-upgrade.timer',
      },
    },
  },
  {
    id: 'dnf-automatic',
    name: 'DNF Automatic',
    logo: 'fedora',
    covers: ['packages'],
    signals: {
      machine: {
        check:
          'for t in dnf-automatic-install.timer dnf5-automatic.timer dnf-automatic.timer; do [ "$(systemctl is-enabled $t 2>/dev/null)" = enabled ] && echo "enabled $t"; done; grep -hE "^ *apply_updates" /etc/dnf/automatic.conf /etc/dnf/dnf5-plugins/automatic.conf 2>/dev/null; true',
        active:
          /enabled dnf-automatic-install\.timer|enabled dnf(5)?-automatic\.timer[\s\S]*apply_updates\s*=\s*(yes|true|1)/,
        off: 'for t in dnf-automatic-install.timer dnf5-automatic.timer dnf-automatic.timer; do [ "$(systemctl is-enabled $t 2>/dev/null)" = enabled ] && systemctl disable --now $t; done; true',
        on: 'for t in dnf-automatic-install.timer dnf5-automatic.timer dnf-automatic.timer; do systemctl cat $t >/dev/null 2>&1 && systemctl enable --now $t && break; done; true',
      },
    },
  },
  {
    id: 'rpm-ostree-automatic',
    name: 'rpm-ostree automatic updates',
    logo: 'fedora',
    covers: ['packages'],
    signals: unit('rpm-ostreed-automatic.timer', {
      also: 'grep -hE "^ *AutomaticUpdatePolicy" /etc/rpm-ostreed.conf 2>/dev/null; ',
      active: /enabled rpm-ostreed-automatic\.timer[\s\S]*AutomaticUpdatePolicy\s*=\s*(stage|apply)/,
    }),
  },
  {
    id: 'zincati',
    name: 'Zincati',
    logo: 'fedora',
    covers: ['packages'],
    signals: unit('zincati.service'),
  },
  {
    id: 'bootc',
    name: 'bootc automatic updates',
    logo: 'fedora',
    covers: ['packages'],
    signals: unit('bootc-fetch-apply-updates.timer'),
  },
  {
    id: 'universal-blue',
    name: 'Universal Blue updates',
    covers: ['packages'],
    signals: unit('uupd.timer'),
  },
  {
    id: 'transactional-update',
    name: 'transactional-update',
    logo: 'opensuse',
    covers: ['packages'],
    signals: unit('transactional-update.timer'),
  },
  {
    id: 'os-update',
    name: 'os-update',
    logo: 'opensuse',
    covers: ['packages'],
    signals: unit('os-update.timer'),
  },
];
