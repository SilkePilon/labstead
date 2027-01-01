import { definePlugin, HostError, type Message } from '@labstead/sdk';
import { deliver } from '../_notify/deliver.ts';
import { explain } from '../_notify/errors.ts';
import {
  type Any,
  bodyLine,
  colors,
  cut,
  escapeAttribute,
  escapeHtml,
  isOver,
  marks,
  OPEN,
  partsOf,
} from '../_notify/message.ts';

const API = '/_matrix/client/v3';
const MOST_TEXT = 2000;
const MOST_PARTS = 15;

const contentOf = (message: Message) => {
  const { title, text, tone, link, parts } = message;
  const shown = partsOf(message).slice(0, MOST_PARTS);
  const rest = (parts?.length ?? 1) - shown.length;
  const more = rest > 0 ? [`${rest} more`] : [];
  const mark = (of: typeof tone) => `<font color="${colors[of]}" data-mx-color="${colors[of]}">●</font>`;
  const html = parts
    ? [
        `<strong>${escapeHtml(title)}</strong>`,
        ...shown.map(
          (part) =>
            `${mark(part.tone)} <strong>${escapeHtml(part.title)}</strong>${part.tone === 'ok' ? '' : `<br>${escapeHtml(cut(part.text, 300))}`}`,
        ),
        ...more,
      ]
    : [`${mark(tone)} <strong>${escapeHtml(title)}</strong><br>${escapeHtml(cut(text, MOST_TEXT))}`];
  const plain = parts
    ? [title, ...shown.map((part) => `${marks[part.tone]} ${cut(bodyLine(part), 400)}`), ...more]
    : [`${marks[tone]} ${title}`, cut(text, MOST_TEXT)];
  return {
    msgtype: isOver(message) ? 'm.notice' : 'm.text',
    body: [...plain, ...(link ? [link] : [])].join('\n'),
    format: 'org.matrix.custom.html',
    formatted_body: [...html, ...(link ? [`<a href="${escapeAttribute(link)}">${OPEN}</a>`] : [])]
      .map((line) => `<p>${line}</p>`)
      .join(''),
  };
};
const join = async (lab: Any): Promise<string> => {
  const { room_id: room } = await lab
    .post<{ room_id: string }>(`${API}/join/${encodeURIComponent(lab.config.room.trim())}`, {})
    .catch(
      explain({
        denied: 'The account has no access to this room. Invite it first',
        missing: 'The room was not found',
        input: 'This is not the ID or address of a room',
      }),
    );
  return room;
};
const isEncrypted = (lab: Any, room: string) =>
  lab.fetch(`${API}/rooms/${encodeURIComponent(room)}/state/m.room.encryption/`).then(({ ok }) => ok);

export default definePlugin({
  id: 'matrix',
  name: 'Matrix',
  what: 'Messages in a room',
  about: 'Sends alerts to a Matrix room, and changes the message when an issue is over.',
  group: 'Notifications',
  popular: 27,
  logo: 'matrix',
  finds: {
    images: [
      'matrixdotorg/synapse',
      'ghcr.io/element-hq/synapse',
      'matrixconduit/matrix-conduit',
      'ghcr.io/continuwuity/continuwuity',
      'forgejo.ellis.link/continuwuation/continuwuity',
    ],
    charts: ['matrix-synapse', 'synapse'],
    port: 8008,
    probe: { path: '/_matrix/client/versions', contains: '"versions"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Home server', example: 'https://matrix.example.com' },
      token: { type: 'secret', label: 'Access token' },
      room: { type: 'text', label: 'Room', example: '!abc:example.com', what: 'ID or address of the room' },
    },
    headers: { Authorization: 'Bearer {token}' },
    guide: {
      get: 'Get access token',
      steps: [
        'Create an account for the messages and sign in with Element',
        'Open *All settings*, then *Help & About*, and copy the *Access Token*',
        'Close Element without signing out, which would end the token',
        'Invite the account to a room without encryption. Its ID is under *Advanced*',
      ],
      access: 'The whole account',
      wide: true,
      why: 'Matrix has no smaller tokens, so use an account of its own',
      docs: 'https://spec.matrix.org/latest/client-server-api/#using-access-tokens',
    },
    test: async (lab) => {
      const { user_id: user } = await lab
        .get<{ user_id: string }>(`${API}/account/whoami`)
        .catch(explain({ login: 'The access token is wrong or has ended' }));
      if (!user) throw new HostError('answer', 'There is no Matrix server at this address');
      const room = await join(lab);
      if (await isEncrypted(lab, room))
        throw new HostError('input', 'This room is encrypted. Choose a room without encryption');
      return { name: 'Matrix', about: `Sends as ${user}` };
    },
  },
  notifier: {
    send: async (lab, message) => {
      const room = await join(lab);
      const put = async (content: object) => {
        const { event_id: id } = await lab.put<{ event_id: string }>(
          `${API}/rooms/${encodeURIComponent(room)}/send/m.room.message/${crypto.randomUUID()}`,
          content,
        );
        return id;
      };
      await deliver(lab, message, {
        send: (next) => put(contentOf(next)),
        edit: (event, part) => {
          const content = contentOf(part);
          return put({
            ...content,
            body: `* ${content.body}`,
            'm.new_content': content,
            'm.relates_to': { rel_type: 'm.replace', event_id: event },
          });
        },
      });
    },
  },
});
