import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { REFRESH } from '../../src/plugins/signin.ts';
import { findPattern } from '../../src/plugins/unlock.ts';
import { createService, type Service } from './service.ts';
import { alex, openSite, removeSite, type Site } from './site.ts';

let site: Site;
let service: Service;
beforeEach(async () => {
  [site, service] = await Promise.all([openSite(), createService()]);
});
afterEach(async () => {
  await site.stop();
  await service.close();
  removeSite(site);
});

describe('signing in with a code', () => {
  const offer = {
    device_code: 'd1',
    user_code: 'ABCD-1234',
    verification_uri: 'https://example.com/code',
    expires_in: 600,
    interval: 1,
  };
  const begin = () => site.call('connections.signIn', { plugin: 'house', fields: { address: service.address } });

  it('waits for the person and stores the key', async () => {
    let asks = 0;
    service.house.answers.set('/oauth/device', offer);
    service.house.answers.set('/oauth/token', () =>
      ++asks < 2
        ? { error: 'authorization_pending' }
        : { access_token: 'right', refresh_token: 'again', expires_in: 3600 },
    );
    const { code, link, poll } = await begin();
    expect({ code, link }).toEqual({ code: 'ABCD-1234', link: 'https://example.com/code' });
    expect(await site.call('connections.signed', { poll })).toEqual({ state: 'waiting' });
    expect(asks).toBe(0);
    let answer = await site.call('connections.signed', { poll });
    for (let index = 0; index < 60 && answer.state === 'waiting'; index++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      answer = await site.call('connections.signed', { poll });
    }
    expect(answer).toMatchObject({ state: 'done', connection: { id: 'house', filled: ['key'] } });
    expect(asks).toBe(2);
    expect(site.core.plugins.secret('house', REFRESH)).toBe('again');
    expect(JSON.stringify(answer)).not.toMatch(/right|again/);
  });

  it('ends when the person says no, and refuses strange answers', async () => {
    service.house.answers.set('/oauth/device', offer);
    service.house.answers.set('/oauth/token', { error: 'access_denied' });
    const { poll } = await begin();
    await new Promise((resolve) => setTimeout(resolve, 1050));
    expect(await site.call('connections.signed', { poll })).toEqual({ state: 'refused' });
    expect(await site.call('connections.signed', { poll })).toEqual({ state: 'refused' });
    service.house.answers.set('/oauth/device', { ...offer, verification_uri: 'javascript:alert(1)' });
    await expect(begin()).rejects.toThrow('does not give a code');
    await expect(site.call('connections.signIn', { plugin: 'chat', fields: {} })).rejects.toThrow('does not offer');
  });
});

describe('reading the key of a running app', () => {
  it('finds it in a file, then in a variable, and tries it', async () => {
    await site.call('connections.save', { plugin: 'house', fields: { address: service.address, key: 'right' } });
    await site.until(() => site.ids('part').length === 1);
    service.house.answers.set('/run', ({ body }: { body: string }) => {
      const { command } = JSON.parse(body) as { command: string };
      if (command.startsWith('base64')) return { out: '', code: 1 };
      return command === 'printenv HOUSE_KEY' ? { out: 'right\n', code: 0 } : { out: '', code: 1 };
    });
    const wanted = { plugin: 'house', app: 'web', fields: { address: service.address }, by: alex };
    expect(await site.core.plugins.unlock(wanted)).toMatchObject({ id: 'house-2', filled: ['key'], app: 'web' });
    service.house.answers.set('/run', { out: Buffer.from('name=x\nkey=wrong\n').toString('base64'), code: 0 });
    await expect(site.core.plugins.unlock(wanted)).rejects.toMatchObject({ code: 'login' });
    service.house.answers.set('/run', { out: '', code: 1 });
    await expect(site.core.plugins.unlock(wanted)).rejects.toThrow('was not found');
    expect(site.core.plugins.finds()).toEqual([expect.objectContaining({ plugin: 'house' })]);
  });

  it('reads variables from the platform when it cannot run a command there', async () => {
    await site.call('connections.save', { plugin: 'house', fields: { address: service.address, key: 'right' } });
    await site.until(() => site.ids('part').length === 1);
    service.house.answers.set('/inside/p1', { labels: {}, variables: { HOUSE_KEY: 'right', OTHER: 'x' } });
    service.house.answers.set('/run', { status: 500 });
    const wanted = { plugin: 'house', app: 'web', fields: { address: service.address }, by: alex };
    expect(await site.core.plugins.unlock(wanted)).toMatchObject({ id: 'house-2', filled: ['key'] });
    expect(service.asked.some(({ body }) => body.includes('printenv'))).toBe(false);
  });

  it('lets the app make a key with a command', async () => {
    await site.call('connections.save', { plugin: 'house', fields: { address: service.address, key: 'right' } });
    await site.until(() => site.ids('part').length === 1);
    service.house.answers.set('/run', ({ body }: { body: string }) => {
      const { command } = JSON.parse(body) as { command: string };
      return command === 'house-cli keys add' ? { out: 'made it\nKey: right\n', code: 0 } : { out: '', code: 1 };
    });
    const wanted = { plugin: 'house', app: 'web', fields: { address: service.address }, by: alex };
    expect(await site.core.plugins.unlock(wanted)).toMatchObject({ id: 'house-2', filled: ['key'] });
  });

  it('does not hang on a bad pattern', () => {
    expect(findPattern('<ApiKey>abc</ApiKey>', '<ApiKey>(\\w+)<')).toBe('abc');
    expect(findPattern('x', '(')).toBeUndefined();
    const started = performance.now();
    expect(findPattern(`${'a'.repeat(40)}!`, '^(a+)+$')).toBeUndefined();
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
