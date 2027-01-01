import { expect, it } from 'vitest';
import { openLive } from '../../_notify/test/live.ts';
import { down, over, several, warning } from '../../_notify/test/messages.ts';

const { MATRIX_URL: address, MATRIX_USER: user, MATRIX_PASSWORD: password } = process.env;
const folder = new URL('..', import.meta.url);
let token = '';
const ask = async (path: string, body?: object): Promise<any> => {
  const answer = await fetch(`${address}/_matrix/client/v3${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  return answer.json();
};

it.skipIf(!address)(
  'sends to a real server and changes the message',
  async () => {
    const signedIn = await ask('/login', {
      type: 'm.login.password',
      identifier: { type: 'm.id.user', user },
      password,
    });
    token = signedIn.access_token;
    const { room_id: room } = await ask('/createRoom', { name: 'Home' });
    await using matrix = await openLive(folder, { address: address!, token, room });
    expect(await matrix.test()).toEqual({ name: 'Matrix', about: `Sends as ${signedIn.user_id}` });
    for (const message of [down, over, several, warning]) await matrix.send(message);
    const { chunk } = await ask(`/rooms/${encodeURIComponent(room)}/messages?dir=b&limit=10`);
    const sent = chunk.filter(({ type }: { type: string }) => type === 'm.room.message').reverse();
    expect(sent).toMatchObject([
      { content: { msgtype: 'm.text' } },
      { content: { 'm.new_content': { msgtype: 'm.notice' }, 'm.relates_to': { event_id: sent[0].event_id } } },
      { content: { msgtype: 'm.text' } },
      { content: { msgtype: 'm.text' } },
    ]);
    expect(sent[0].content.formatted_body).toContain('Exit &lt;1&gt; &amp; out of memory');

    const { room_id: closed } = await ask('/createRoom', {
      initial_state: [{ type: 'm.room.encryption', state_key: '', content: { algorithm: 'm.megolm.v1.aes-sha2' } }],
    });
    await using secret = await openLive(folder, { address: address!, token, room: closed });
    await expect(secret.test()).rejects.toThrow('This room is encrypted');
    await using wrong = await openLive(folder, { address: address!, token: 'syt_wrong_token', room });
    await expect(wrong.test()).rejects.toThrow('The access token is wrong');
    await using lost = await openLive(folder, { address: address!, token, room: '#nothing:home.example' });
    await expect(lost.test()).rejects.toThrow('The room was not found');
  },
  30_000,
);
