import type { Message } from '@labstead/sdk';

export const link = 'https://home.example/#home/app/jellyfin';
export const down: Message = {
  id: 'issue-1',
  title: 'my_app is down',
  text: 'Exit <1> & out of memory',
  tone: 'bad',
  link,
};
export const warning: Message = { id: 'issue-2', title: 'Volume photos', text: 'Full in 4 weeks', tone: 'look', link };
export const over: Message = {
  id: 'issue-1',
  title: 'my_app is running again',
  text: 'Lasted 5 minutes',
  tone: 'ok',
  link,
};
export const several: Message = {
  title: '2 new issues',
  text: 'my_app is down. Exit <1> & out of memory\nVolume photos. Full in 4 weeks',
  tone: 'bad',
  link: 'https://home.example/#home/needs',
  parts: [down, warning],
};
export const many: Message = {
  ...several,
  title: '30 new issues',
  parts: Array.from({ length: 30 }, (_, index) => ({
    id: `many-${index}`,
    title: `app-${index} is down`,
    text: 'x'.repeat(400),
    tone: 'bad' as const,
    link: `https://home.example/#home/app/app-${index}`,
  })),
};
export const test: Message = {
  title: 'Test message',
  text: 'Home can send messages to this channel.',
  tone: 'ok',
  link: 'https://home.example/#home/needs',
};
