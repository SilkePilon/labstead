import type { Message } from '@labstead/sdk';
import { colors, escapeAttribute, escapeHtml, OPEN, partsOf } from '../../_notify/message.ts';
import { domainOf } from './servers.ts';
import { base64 } from './smtp.ts';

const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (value: number) => String(value).padStart(2, '0');

export const dateText = (date: Date) =>
  `${days[date.getUTCDay()]}, ${date.getUTCDate()} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()} ${two(date.getUTCHours())}:${two(date.getUTCMinutes())}:${two(date.getUTCSeconds())} +0000`;

const isPlain = (text: string) => /^[\x20-\x7e]*$/.test(text);
export const headerText = (text: string): string => {
  const clean = text.replace(/[\r\n\t]+/g, ' ');
  if (isPlain(clean) && clean.length < 60 && !clean.includes('=?')) return clean;
  const words: string[] = [];
  let word = '';
  for (const letter of clean) {
    if (new TextEncoder().encode(word + letter).length > 42) {
      words.push(word);
      word = '';
    }
    word += letter;
  }
  return [...words, word].map((part) => `=?UTF-8?B?${base64(part)}?=`).join('\r\n ');
};
const lines = (text: string) => base64(text).replace(/.{76}(?=.)/g, '$&\r\n');

const textOf = (message: Message) => {
  const list = partsOf(message).map(({ title, text, link }) =>
    [message.parts ? title : '', text, message.parts && link ? link : ''].filter(Boolean).join('\n'),
  );
  return [...list, ...(message.link ? [`${OPEN}: ${message.link}`] : [])].join('\n\n');
};
const box = ({ title, text, tone, link }: ReturnType<typeof partsOf>[number]) => {
  const name = escapeHtml(title);
  const head = link
    ? `<a href="${escapeAttribute(link)}" style="color:#16181d;text-decoration:none">${name}</a>`
    : name;
  return `<tr><td style="padding:14px 18px;border-left:4px solid ${colors[tone]};background:#f6f7f9"><div style="font-size:16px;font-weight:600;color:#16181d">${head}</div><div style="margin-top:4px;font-size:14px;color:#4b515c">${escapeHtml(text).replaceAll('\n', '<br>')}</div></td></tr><tr><td style="height:8px"></td></tr>`;
};
const htmlOf = (message: Message) => {
  const open = message.link
    ? `<a href="${escapeAttribute(message.link)}" style="display:inline-block;margin-top:8px;padding:9px 16px;border-radius:8px;background:#16181d;color:#ffffff;font-size:14px;text-decoration:none">${OPEN}</a>`
    : '';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(message.title)}</title></head><body style="margin:0;padding:24px 12px;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:#ffffff"><table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;margin:0 auto">${partsOf(message).map(box).join('')}<tr><td>${open}</td></tr></table></body></html>`;
};

export interface Envelope {
  from: string;
  to: string[];
}
export function mailOf(message: Message, { from, to }: Envelope, now = new Date(), id: string = crypto.randomUUID()) {
  const domain = domainOf(from);
  const edge = `=_${id}`;
  const part = (type: string, text: string) =>
    `--${edge}\r\nContent-Type: ${type}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${lines(text)}\r\n`;
  const thread = message.id && `<${message.id.replace(/[^\w.-]/g, '_').slice(0, 100)}.issue@${domain}>`;
  const headers = [
    `Date: ${dateText(now)}`,
    `From: Alerts <${from}>`,
    `To: ${to.join(',\r\n ')}`,
    `Subject: ${headerText(message.title)}`,
    `Message-ID: <${id}@${domain}>`,
    ...(thread ? [`In-Reply-To: ${thread}`, `References: ${thread}`] : []),
    ...(message.tone === 'bad' ? ['X-Priority: 1', 'Importance: high'] : []),
    'Auto-Submitted: auto-generated',
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${edge}"`,
  ];
  return `${headers.join('\r\n')}\r\n\r\n${part('text/plain', textOf(message))}${part('text/html', htmlOf(message))}--${edge}--`;
}
