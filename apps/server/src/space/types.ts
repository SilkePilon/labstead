import type { SpaceType } from '@labstead/protocol';

export const looks: Record<SpaceType, { name: string; icon: string }> = {
  series: { name: 'Series', icon: 'tv' },
  movies: { name: 'Movies', icon: 'film' },
  music: { name: 'Music', icon: 'music' },
  books: { name: 'Audiobooks and books', icon: 'headphones' },
  photos: { name: 'Photos', icon: 'picture' },
  videos: { name: 'Videos', icon: 'video' },
  files: { name: 'Files', icon: 'folder' },
  downloads: { name: 'Downloads', icon: 'download' },
  containers: { name: 'Containers', icon: 'package' },
  apps: { name: 'App data', icon: 'apps' },
  logs: { name: 'Logs', icon: 'terminal' },
  folder: { name: 'Folder', icon: 'folder' },
  other: { name: 'Other', icon: 'drive' },
};
const byName: [RegExp, SpaceType][] = [
  [/^(tv|tv[ _-]?(shows|series)|shows|series|serien|anime)$/i, 'series'],
  [/^(movies?|films?|filme)$/i, 'movies'],
  [/^(music|musik|muziek|audio)$/i, 'music'],
  [/^(audio ?books|books|ebooks|podcasts)$/i, 'books'],
  [/^(photos?|pictures|images|fotos|immich|photoprism)$/i, 'photos'],
  [/^(videos?|home ?videos|youtube)$/i, 'videos'],
  [/^(downloads?|torrents?|usenet|nzbget|sabnzbd|qbittorrent)$/i, 'downloads'],
  [/^(documents|nextcloud|owncloud|files|paperless)$/i, 'files'],
];
export const typeOfName = (name: string) => byName.find(([test]) => test.test(name))?.[1];
export const engines = [
  '/var/lib/docker',
  '/var/lib/containerd',
  '/var/lib/containers',
  '/var/lib/rancher/k3s/agent/containerd',
  '/var/snap/docker/common/var-lib-docker',
];
export const engineParts: Record<string, string> = {
  overlay2: 'Images and containers',
  image: 'Images and containers',
  containerd: 'Images and containers',
  rootfs: 'Images and containers',
  storage: 'Images and containers',
  'io.containerd.content.v1.content': 'Images and containers',
  'io.containerd.snapshotter.v1.overlayfs': 'Images and containers',
  volumes: 'Volumes',
  buildkit: 'Build cache',
  containers: 'Container logs',
};
const passages = new Set([
  'mnt',
  'srv',
  'data',
  'media',
  'storage',
  'var',
  'lib',
  'opt',
  'volume1',
  'volume2',
  'user',
  'share',
  'shares',
  'tank',
  'pool',
  'export',
  'appdata',
  'docker',
  'volumes',
  '_data',
]);
export const isPassage = (name: string) => passages.has(name.toLowerCase());
