import { talk } from '@labstead/kit/test';

const day = 86_400_000;
const text = (at: number) => new Date(at).toISOString().replace('T', ' ').replace('Z', '');
export const now = Date.now();
export const beat = (status: number, minutesAgo: number, more: object = {}) => ({
  status,
  time: text(now - minutesAgo * 60_000),
  msg: status === 1 ? '200 - OK' : 'Request failed with status code 502',
  ping: status === 1 ? 12 : null,
  ...more,
});
const monitors = {
  1: { id: 1, name: 'Photos', active: true, type: 'http', url: 'https://photos.example.com/', hostname: null },
  2: { id: 2, name: 'Wiki', active: true, type: 'keyword', url: 'https://wiki.example.com/', hostname: null },
  3: { id: 3, name: 'Database', active: 1, type: 'port', url: 'https://', hostname: 'db.example.com', port: 5432 },
  4: { id: 4, name: 'Old site', active: false, type: 'http', url: 'http://old.example.com/', hostname: null },
  5: { id: 5, name: 'All', active: true, type: 'group', url: 'https://', hostname: null },
};
const beats: Record<string, object[]> = {
  1: [beat(0, 9), beat(1, 8), beat(1, 1)],
  2: [beat(1, 3), beat(0, 2), beat(0, 1)],
  3: [beat(3, 1, { msg: 'Monitor under maintenance' })],
  4: [beat(1, 500)],
  5: [beat(0, 1)],
};
const certificate = {
  valid: false,
  certInfo: {
    subject: { CN: 'example.com' },
    issuer: { O: "Let's Encrypt", CN: 'R12' },
    subjectaltname: 'DNS:example.com, DNS:*.example.com',
    valid_from: new Date(now - 60 * day).toUTCString(),
    valid_to: new Date(now + 30 * day).toUTCString(),
    fingerprint256: 'AA:BB:CC',
  },
};

export function kuma({ login = { ok: true }, version = '2.5.14', list = monitors as object } = {}) {
  const calls: [name: string, ...parts: unknown[]][] = [];
  const event = (...parts: unknown[]) => `42${JSON.stringify(parts)}`;
  const answers: Record<string, unknown> = {
    login,
    pauseMonitor: { ok: true },
    resumeMonitor: { ok: false, msg: 'You do not own this monitor.' },
    getMonitorChartData: {
      ok: true,
      data: [
        { timestamp: Math.floor(now / 1000) - 120, up: 3, down: 1, avgPing: 20 },
        { timestamp: Math.floor(now / 1000) - 60, up: 0, down: 0, avgPing: 0 },
      ],
    },
    getMonitorBeats: { ok: true, data: [beat(1, 4), beat(0, 2)] },
  };
  const server = talk(
    (part) => {
      if (part === '40') return ['40{"sid":"b"}', event('info', { primaryBaseURL: null }), '2'];
      const found = part.match(/^42(\d+)(.*)$/s);
      if (!found) return [];
      const [name, ...parts] = JSON.parse(found[2]!) as [string, ...unknown[]];
      calls.push([name, ...parts]);
      const answer = `43${found[1]}${JSON.stringify([answers[name]])}`;
      if (name !== 'login' || !(login as { ok?: boolean }).ok) return [answer];
      return [
        answer,
        event('info', { version }),
        event('monitorList', list),
        ...Object.keys(list).map((id) => event('heartbeatList', id, beats[id] ?? [], false)),
        ...Object.keys(list)
          .slice(0, 2)
          .map((id) => event('certInfo', Number(id), JSON.stringify(certificate))),
      ];
    },
    { greeting: ['0{"sid":"a","pingInterval":25000}'] },
  );
  return { answers: { 'GET /socket.io/?EIO=4&transport=websocket': server }, calls };
}
