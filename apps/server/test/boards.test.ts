import type { Board } from '@labstead/protocol';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { itemOf } from './kit/parts.ts';
import { Stream, startTest, type TestServer, type Visitor } from './kit/server.ts';

const page = (id: string, widgets: Board['widgets'] = []): Board => ({ id, name: id, widgets });

describe('pages', () => {
  let server: TestServer;
  let owner: Visitor;
  beforeAll(async () => {
    server = await startTest();
    owner = await server.owner();
  });
  afterAll(() => server.clean());

  it('makes pages through a page maker at the end of the setup', async () => {
    server.core.boards.maker({
      list: () => [{ id: 'home', name: 'Home', icon: 'home', widgets: 3, sizes: ['1x1', '2x1', '2x2'] }],
      make: (ids) => (ids ?? ['home']).map((id) => ({ ...page(id), auto: true })),
    });
    expect(await owner.call('setup.pages', {})).toHaveLength(1);
    await owner.call('setup.finish', { pages: ['home', 'media'] });
    expect((await owner.boot()).boards.map((one: Board) => one.id)).toEqual(['home', 'media']);
  });
  it('saves, orders and removes, and tells open pages', async () => {
    const stream = await Stream.open(owner, ['boards']);
    await stream.until((message) => message.reset && message.set.length === 2);
    await owner.call('boards.save', page('lab', [{ id: 'a', kind: 'cpu', size: '1x1' }]));
    expect(await stream.until((message) => !message.reset && message.set?.[0].id === 'lab')).toMatchObject({
      topic: 'boards',
    });
    await owner.call('boards.order', { ids: ['lab', 'home'] });
    const sorted = await stream.until(
      (message) => message.reset && message.set[0]?.id === 'lab' && message.set.length === 3,
    );
    expect(sorted.set.map((one: Board) => [one.id, one.order])).toEqual([
      ['lab', 0],
      ['home', 1],
      ['media', 2],
    ]);
    await owner.call('boards.remove', { id: 'media' });
    await stream.until((message) => message.gone?.includes('media'));
    await owner.call('boards.remove', { id: 'home' });
    await expect(owner.call('boards.remove', { id: 'lab' })).rejects.toThrow('At least one page');
    stream.stop();
  });
  it('checks what is saved', async () => {
    const same = [
      { id: 'a', kind: 'cpu', size: '1x1' as const },
      { id: 'a', kind: 'memory', size: '1x1' as const },
    ];
    await expect(owner.call('boards.save', page('lab', same))).rejects.toThrow('same id');
    await expect(owner.call('boards.save', page('a b'))).rejects.toThrow('id of a page');
    await expect(
      owner.call('boards.save', page('lab', [{ id: 'a', kind: 'cpu', size: '9x9' as '1x1' }])),
    ).rejects.toMatchObject({ status: 422 });
    for (let at = 1; at < 40; at++) await owner.call('boards.save', page(`p${at}`));
    await expect(owner.call('boards.save', page('one-more'))).rejects.toThrow('40 pages or fewer');
  });
  it('leaves out widgets of apps that an account may not see', async () => {
    server.items.put(itemOf('app', 'jellyfin'), itemOf('app', 'vault'));
    await owner.call(
      'boards.save',
      page('lab', [
        { id: 'a', kind: 'app', size: '1x1', source: 'jellyfin' },
        { id: 'b', kind: 'app', size: '1x1', source: 'vault' },
      ]),
    );
    const guest = await server.join(owner, 'Sam', 'member', ['jellyfin']);
    const lab = (await guest.boot()).boards.find((one: Board) => one.id === 'lab');
    expect(lab.widgets.map((widget: { id: string }) => widget.id)).toEqual(['a']);
    await expect(guest.call('boards.save', page('lab'))).rejects.toThrow('only sees selected apps');
  });
  it('keeps pages after a restart', async () => {
    const again = await startTest({}, { data: server.config.data });
    expect(again.core.boards.all()).toHaveLength(server.core.boards.all().length);
    await again.stop();
  });
});
