import { describe, expect, it, vi } from 'vitest';
import { createExposure } from '../../src/checks/exposure.ts';
import { createLab } from '../items/lab.ts';

const route = (host: string, more: object = {}) => ({
  ...{ id: host, name: host, state: 'running', host, encrypted: true },
  ...more,
});
const setup = (addresses: Record<string, string | undefined>) => {
  const lab = createLab();
  lab.plugin('kubernetes', { rank: { route: 30 } });
  lab.plugin('cloudflare', {});
  const asked: string[] = [];
  const exposure = createExposure(lab.core, async (host, port) => {
    asked.push(`${host}:${port}`);
    return addresses[host];
  });
  const reachOf = (name: string) =>
    (lab.items.all('route') as unknown as { name: string; reach?: string }[]).find((one) => one.name === name)?.reach;
  return { lab, asked, exposure, reachOf };
};

describe('exposure of addresses', () => {
  it('says public only when the name leads to a public address', async () => {
    const { lab, asked, exposure, reachOf } = setup({
      'app.someone.dev': '104.16.1.2',
      'inside.someone.dev': '192.168.1.20',
      'tail.someone.dev': '100.101.102.103',
      'six.someone.dev': '::ffff:10.0.0.5',
    });
    const names = ['app.someone.dev', 'inside.someone.dev', 'tail.someone.dev', 'six.someone.dev', 'gone.someone.dev'];
    lab.give('kubernetes', { route: names.map((name) => route(name)) });
    expect(reachOf('app.someone.dev')).toBeUndefined();
    await exposure.work();
    expect(names.map(reachOf)).toEqual(['public', undefined, 'private', undefined, undefined]);
    expect(asked).toHaveLength(5);
    expect(asked).toContain('app.someone.dev:443');
    expect(lab.ids('route')).toHaveLength(5);
  });

  it('does not ask for names and addresses that only exist at home, nor for wildcards', async () => {
    const { lab, asked, exposure } = setup({});
    const hosts = ['photos.lan', 'nas', '192.168.1.4:8080', '*.someone.dev', 'photos.tail1.ts.net'];
    lab.give('kubernetes', { route: hosts.map((host) => route(host)) });
    await exposure.work();
    expect(asked).toEqual([]);
  });

  it('uses the port of the address, and 80 without encryption', async () => {
    const { lab, asked, exposure } = setup({});
    lab.give('kubernetes', {
      route: [route('a.someone.dev:8443'), route('b.someone.dev', { encrypted: false })],
    });
    await exposure.work();
    expect(asked.sort()).toEqual(['a.someone.dev:8443', 'b.someone.dev:80']);
  });

  it('believes a tunnel more than a private address at home', async () => {
    const { lab, exposure, reachOf } = setup({ 'app.someone.dev': '192.168.1.20' });
    lab.give('kubernetes', { route: [route('app.someone.dev')] });
    await exposure.work();
    expect(reachOf('app.someone.dev')).toBeUndefined();
    lab.give('cloudflare', { route: [route('app.someone.dev', { reach: 'public' })] });
    await exposure.work();
    expect(reachOf('app.someone.dev')).toBe('public');
    expect(lab.ids('route')).toHaveLength(1);
  });

  it('keeps what it knows while a name does not answer, and learns when it moves home', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    try {
      const addresses: Record<string, string | undefined> = { 'app.someone.dev': '104.16.1.2' };
      const { lab, exposure, reachOf } = setup(addresses);
      lab.give('kubernetes', { route: [route('app.someone.dev')] });
      await exposure.work();
      const later = async (hours: number) => {
        vi.setSystemTime(Date.now() + hours * 3_600_000);
        await exposure.work();
      };
      addresses['app.someone.dev'] = undefined;
      await later(13);
      expect(reachOf('app.someone.dev')).toBe('public');
      addresses['app.someone.dev'] = '192.168.1.20';
      await later(2);
      expect(reachOf('app.someone.dev')).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});
