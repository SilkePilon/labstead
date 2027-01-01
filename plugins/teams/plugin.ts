import { definePlugin, HostError, HttpError, type Message, type MessagePart } from '@labstead/sdk';
import { cut, escapeMarkdown, OPEN, partsOf } from '../_notify/message.ts';

const styles = { bad: 'attention', look: 'warning', ok: 'good' } as const;
const MOST_TEXT = 600;
const MOST_LETTERS = 2000;
const MOST_PARTS = 15;

const block = (text: string, more: object = {}) => ({ type: 'TextBlock', text, wrap: true, ...more });
const box = ({ title, text, tone }: MessagePart, most: number) => ({
  type: 'Container',
  style: styles[tone],
  bleed: true,
  spacing: 'Small',
  items: [
    block(escapeMarkdown(cut(title, 250)), { weight: 'Bolder' }),
    ...(text ? [block(escapeMarkdown(cut(text, most)), { spacing: 'None' })] : []),
  ],
});
const cardOf = (message: Message) => {
  const { title, parts, link } = message;
  const shown = partsOf(message).slice(0, MOST_PARTS);
  const rest = (parts?.length ?? 1) - shown.length;
  return {
    type: 'AdaptiveCard',
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
    version: '1.4',
    msteams: { width: 'Full' },
    fallbackText: title,
    body: [
      ...(parts ? [block(escapeMarkdown(title), { weight: 'Bolder', size: 'Medium' })] : []),
      ...shown.map((part) => box(part, parts ? MOST_TEXT : MOST_LETTERS)),
      ...(rest > 0 ? [block(`${rest} more`)] : []),
    ],
    ...(link && { actions: [{ type: 'Action.OpenUrl', title: OPEN, url: link }] }),
  };
};

export default definePlugin({
  id: 'teams',
  name: 'Microsoft Teams',
  what: 'Messages in a channel or chat',
  about: 'Sends alerts to Microsoft Teams through a workflow.',
  group: 'Notifications',
  logo: 'microsoft-teams',
  reach: ['{webhook}'],
  connect: {
    fields: {
      webhook: {
        type: 'secret',
        label: 'Webhook address',
        what: 'The address that the workflow shows after it is saved',
      },
    },
    guide: {
      get: 'Create workflow',
      steps: [
        'Select *More options* next to the channel, then *Workflows*',
        'Choose *Send webhook alerts to a channel*, for alerts from anyone',
        'Choose the team and channel, select *Save* and copy the address',
      ],
      access: 'Send messages to one channel',
      docs: 'https://support.microsoft.com/en-us/office/create-incoming-webhooks-with-workflows-for-microsoft-teams-8ae491c7-0394-4861-ba59-055e33f75498',
    },
    test: async (lab) => {
      const answer = await lab.fetch(lab.secret('webhook'), { method: 'GET', redirect: 'manual' });
      if (answer.status >= 500) throw new HostError('service', 'The workflow service does not answer');
      return { name: 'Microsoft Teams', about: 'Only a test message shows if the workflow works' };
    },
  },
  notifier: {
    send: async (lab, message) => {
      const answer = await lab.fetch(lab.secret('webhook'), {
        method: 'POST',
        json: {
          type: 'message',
          attachments: [
            { contentType: 'application/vnd.microsoft.card.adaptive', contentUrl: null, content: cardOf(message) },
          ],
        },
      });
      if (answer.ok) return;
      if ([401, 403, 404, 410].includes(answer.status))
        throw new HostError('login', 'The workflow was deleted, turned off or only allows people');
      throw new HttpError(answer.status, undefined, await answer.text());
    },
  },
});
