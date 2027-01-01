import { expect, it } from 'vitest';
import { openLive } from '../../_notify/test/live.ts';
import { down, many, over, several } from '../../_notify/test/messages.ts';

const { MATTERMOST_URL: address, MATTERMOST_USER: user, MATTERMOST_PASSWORD: password } = process.env;
const folder = new URL('..', import.meta.url);
let token = '';
const ask = async (path: string, body?: object): Promise<any> => {
  const answer = await fetch(`${address}/api/v4${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  token ||= answer.headers.get('token') ?? '';
  return answer.json();
};

it.skipIf(!address)(
  'sends to a real server',
  async () => {
    await ask('/users/login', { login_id: user, password });
    const name = `home-${Date.now()}`;
    const team = await ask('/teams', { name, display_name: 'Home', type: 'O' });
    const channel = await ask('/channels', { team_id: team.id, name: 'alerts', display_name: 'Alerts', type: 'O' });
    const { id } = await ask('/hooks/incoming', { channel_id: channel.id, display_name: 'Home' });
    await using mattermost = await openLive(folder, { webhook: `${address}/hooks/${id}` });
    expect(await mattermost.test()).toEqual({ name: 'Mattermost' });
    for (const message of [down, several, many, over]) await mattermost.send(message);
    const { order, posts } = await ask(`/channels/${channel.id}/posts`);
    const sent = order
      .map((key: string) => posts[key])
      .filter(({ props }: { props: { attachments?: unknown } }) => props.attachments)
      .reverse();
    expect(sent).toHaveLength(4);
    expect(sent[0].props.attachments).toMatchObject([{ title: down.title, title_link: down.link, color: '#e5484d' }]);
    expect(sent[1]).toMatchObject({ message: `**${several.title}**` });
    expect(sent[2].props.attachments).toHaveLength(16);
    await using wrong = await openLive(folder, { webhook: `${address}/hooks/${'a'.repeat(26)}` });
    await expect(wrong.test()).rejects.toThrow('The webhook was deleted or the address is wrong');
    await using other = await openLive(folder, { webhook: `${address}/api/v4/system/ping` });
    await expect(other.test()).rejects.toThrow(/webhook/);
  },
  30_000,
);
