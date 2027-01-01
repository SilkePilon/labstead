import { definePlugin, HostError, HttpError, type Message, type MessagePart } from '@labstead/sdk';
import { type Any, colors, cut, escapeHtml, isOver, OPEN, partsOf } from '../_notify/message.ts';

const MOST_TEXT = 2900;
const MOST_PARTS = 15;
const texts: Record<string, string> = {
  no_service: 'The webhook was deleted or the address is not complete',
  no_service_id: 'The address is not complete',
  no_team: 'The address is not complete',
  invalid_token: 'The webhook was deleted or the address is not complete',
  no_active_hooks: 'The webhook is disabled',
  channel_not_found: 'The channel no longer exists',
  channel_is_archived: 'The channel is archived',
  action_prohibited: 'An admin of Slack does not allow this',
  posting_to_general_channel_denied: 'Only admins may write in this channel',
  team_disabled: 'This Slack workspace is disabled',
};
const plain = (text: string) => ({ type: 'plain_text', text: cut(text, MOST_TEXT), emoji: false });
const line = ({ title, text, tone }: MessagePart) => ({
  type: 'section',
  text: {
    type: 'mrkdwn',
    text: cut(`*${escapeHtml(title)}*${tone === 'ok' ? '' : `\n${escapeHtml(text)}`}`, MOST_TEXT),
  },
});
const button = (link: string) => ({
  type: 'actions',
  elements: [{ type: 'button', text: { type: 'plain_text', text: OPEN }, url: link, action_id: 'open' }],
});
const attachmentsOf = (message: Message) => {
  const { parts, text, tone, link } = message;
  const open = link && link.length <= 3000 ? [button(link)] : [];
  if (!parts)
    return [{ color: colors[tone], blocks: [{ type: 'section', text: plain(text || message.title) }, ...open] }];
  const rest = parts.length - MOST_PARTS;
  const end = [...(rest > 0 ? [{ type: 'section', text: plain(`${rest} more`) }] : []), ...open];
  return [
    ...partsOf(message)
      .slice(0, MOST_PARTS)
      .map((part) => ({ color: colors[part.tone], blocks: [line(part)] })),
    ...(end.length ? [{ blocks: end }] : []),
  ];
};
const post = async (lab: Any, body: object) => {
  const answer = await lab.fetch(lab.secret('webhook'), { method: 'POST', json: body }).catch((error: unknown) => {
    if (error instanceof HostError && error.code === 'blocked')
      throw new HostError('blocked', 'This is not the address of a Slack webhook');
    throw error;
  });
  return { status: answer.status, text: (await answer.text()).trim() };
};

export default definePlugin({
  id: 'slack',
  name: 'Slack',
  what: 'Messages in a channel',
  about: 'Sends alerts to a Slack channel.',
  group: 'Notifications',
  popular: 28,
  logo: 'slack',
  reach: ['hooks.slack.com'],
  connect: {
    fields: {
      webhook: { type: 'secret', label: 'Webhook address', example: 'https://hooks.slack.com/services/…' },
    },
    guide: {
      get: 'Create webhook',
      steps: [
        'Select *Create New App*, then *From scratch*, and choose the workspace',
        'Open *Incoming Webhooks* and turn on *Activate Incoming Webhooks*',
        'Select *Add New Webhook to Workspace* and choose the channel',
        'Copy the address under *Webhook URL*',
      ],
      access: 'Send messages to one channel',
      open: { label: 'Open Slack apps', url: 'https://api.slack.com/apps' },
      docs: 'https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/',
    },
    test: async (lab) => {
      const { status, text } = await post(lab, {});
      if (status !== 400 || !/^(no_text|invalid_payload)$/.test(text))
        throw new HostError(status === 403 || status === 404 ? 'login' : 'answer', texts[text] ?? texts.no_service);
      return { name: 'Slack' };
    },
  },
  notifier: {
    send: async (lab, message) => {
      const mark = isOver(message) ? '' : '*';
      const { status, text } = await post(lab, {
        text: `${mark}${escapeHtml(cut(message.title, 200))}${mark}`,
        attachments: attachmentsOf(message),
      });
      if (status !== 200)
        throw texts[text] ? new HostError('input', texts[text]) : new HttpError(status, undefined, text);
    },
  },
});
