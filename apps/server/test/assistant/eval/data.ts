import { DAY, GIB, HOUR, type Home, MINUTE } from '../home.ts';

export const fillMore = (home: Home) => {
  const now = Date.now();
  home.put('volume', [
    { id: 'photos', name: 'photos', state: 'healthy', used: 612e9, size: 700e9, apps: ['immich'], machine: 'nas' },
    { id: 'media', name: 'media', state: 'healthy', used: 3.1e12, size: 8e12, apps: ['jellyfin'], machine: 'nas' },
    {
      id: 'grafana-data',
      name: 'grafana-data',
      state: 'healthy',
      used: 1.2e9,
      size: 10e9,
      apps: ['grafana'],
      machine: 'pi',
    },
  ]);
  home.past.set(
    'volume photos used',
    Array.from({ length: 31 }, (_, i) => [now - (30 - i) * DAY, 552e9 + i * 2e9]),
  );
  home.past.set(
    'volume media used',
    Array.from({ length: 31 }, (_, i) => [now - (30 - i) * DAY, 3.07e12 + i * 1e9]),
  );
  home.put('update', [
    {
      id: 'jellyfin-10.12.4',
      name: 'Jellyfin',
      state: 'scheduled',
      type: 'app',
      installed: '10.12.3',
      available: '10.12.4',
      size: 'patch',
      releasedAt: now - 4 * DAY,
      app: 'jellyfin',
      needs: ['restart'],
    },
    {
      id: 'grafana-14',
      name: 'Grafana',
      state: 'review',
      type: 'app',
      installed: '13.1',
      available: '14.0',
      size: 'major',
      releasedAt: now - 21 * DAY,
      app: 'grafana',
      needs: ['breaking', 'oneway'],
      notes: 'Angular panels are removed. The database can not be rolled back after the upgrade.',
    },
    {
      id: 'pi-packages',
      name: 'Raspberry Pi',
      state: 'scheduled',
      type: 'packages',
      installed: '0',
      available: '12 packages',
      fixes: 3,
      machine: 'pi',
      needs: ['security', 'reboot'],
    },
  ]);
  home.put('certificate', [
    {
      id: 'home',
      name: 'home.example',
      hosts: ['home.example'],
      expiresAt: now + 61 * DAY,
      issuer: "Let's Encrypt",
      renews: true,
    },
    {
      id: 'old',
      name: 'old.example',
      hosts: ['old.example'],
      expiresAt: now + 6 * DAY,
      issuer: "Let's Encrypt",
      renews: false,
    },
  ]);
  home.put('job', [
    {
      id: 'photo-scan',
      name: 'Photo scan',
      state: 'failed',
      enabled: true,
      lastAt: now - 5 * HOUR,
      nextAt: now + 19 * HOUR,
      problem: 'Folder /photos/2026 is not readable',
    },
    {
      id: 'cleanup',
      name: 'Cleanup',
      state: 'succeeded',
      enabled: true,
      lastAt: now - 2 * HOUR,
      nextAt: now + 22 * HOUR,
    },
  ]);
  home.put('adblock', [
    { id: 'dns', name: 'Pi-hole', state: 'running', queries: 48_210, blocked: 9642, clients: 23, app: 'pihole' },
  ]);
  home.put('internet', [
    {
      id: 'internet',
      name: 'Internet',
      state: 'online',
      latency: 9,
      testDownload: 117e6,
      testUpload: 12e6,
      provider: 'Example Fiber',
    },
  ]);
  home.issue({
    id: 'issue-immich',
    title: 'Immich is down',
    why: 'Out of memory',
    kind: 'app',
    on: 'immich',
    app: 'immich',
    since: now - 12 * MINUTE,
  });
  home.issue({
    id: 'issue-job',
    rule: 'job.failed',
    tone: 'look',
    title: 'Photo scan failed',
    why: 'Folder /photos/2026 is not readable',
    kind: 'job',
    on: 'photo-scan',
    since: now - 5 * HOUR,
  });
  home.past.set(
    'machine mini temperature',
    Array.from({ length: 48 }, (_, i) => [now - (48 - i) * 30 * MINUTE, i === 30 ? 78 : 55 + (i % 6)]),
  );
  home.past.set(
    'machine mini memoryUsed',
    Array.from({ length: 48 }, (_, i) => [now - (48 - i) * 30 * MINUTE, (20 + i / 12) * GIB]),
  );
  home.log_('jellyfin', [
    { time: now - 50 * MINUTE, text: 'Transcoding started for The Long Night', level: 'info' },
    { time: now - 3 * HOUR, text: 'Could not read subtitle file ep4.srt', level: 'warn' },
  ]);
};
