import { expect, it } from 'vitest';
import { openLive } from '../../_notify/test/live.ts';
import { down, over, several } from '../../_notify/test/messages.ts';
import { dateText, headerText, mailOf } from '../src/mail.ts';
import { serverOf } from '../src/servers.ts';
import { fakeMail } from './fake.ts';

const folder = new URL('..', import.meta.url);
const base = { to: 'alex@example.com', from: 'home@example.com' };
const decoded = (text: string) =>
  text
    .replace(/\?=\r\n =\?UTF-8\?B\?/g, '?==?UTF-8?B?')
    .replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_, word: string) => Buffer.from(word, 'base64').toString());

it('sends through a server without sign-in', async () => {
  const { address, said } = await fakeMail();
  await using email = await openLive(folder, {
    ...base,
    to: 'Alex <alex@example.com>; sam@bücher.example',
    server: address,
  });
  expect(await email.test()).toEqual({ name: 'Email', about: 'Sends to 2 addresses' });
  expect(said).not.toContain('DATA');
  await email.send(down);
  const mail = said.slice(said.indexOf('DATA') + 1);
  expect(said).toContain('MAIL FROM:<home@example.com>');
  expect(said).toContain('RCPT TO:<sam@xn--bcher-kva.example>');
  expect(mail).toContain('Subject: my_app is down');
  expect(mail.at(-2)).toBe('.');
});
it('never sends a password without encryption', async () => {
  const { address, said } = await fakeMail({ EHLO: '250-mail\r\n250 AUTH PLAIN LOGIN' });
  await using email = await openLive(folder, { ...base, user: 'alex', password: 'very-secret', server: address });
  await expect(email.test()).rejects.toThrow('the password is not sent');
  expect(said.filter((line) => line.startsWith('AUTH'))).toEqual([]);
});
it('explains what the server refuses', async () => {
  const sender = await fakeMail({ MAIL: '550 5.7.1 Not your address' });
  await using one = await openLive(folder, { ...base, server: sender.address });
  await expect(one.test()).rejects.toThrow('The sender home@example.com is refused: Not your address');
  const later = await fakeMail({ RCPT: '450 4.2.0 Greylisted' });
  await using two = await openLive(folder, { ...base, server: later.address });
  await two.test();
  await expect(two.send(down)).rejects.toThrow('Greylisted');
  const web = await fakeMail({ greeting: 'HTTP/1.1 400 Bad Request\r\n' });
  await using three = await openLive(folder, { ...base, server: web.address });
  await expect(three.test()).rejects.toThrow('This is not a mail server');
  await using four = await openLive(folder, { ...base, to: 'alex', server: web.address });
  await expect(four.test()).rejects.toThrow('"alex" is not an email address');
});
it('knows the servers of large providers', () => {
  expect(serverOf('', 'alex@gmail.com')).toEqual({ host: 'smtp.gmail.com', port: 465 });
  expect(serverOf(undefined, 'alex@yahoo.co.uk').host).toBe('smtp.mail.yahoo.com');
  expect(serverOf('smtp://mail.example.com', '')).toEqual({ host: 'mail.example.com', port: 587 });
  expect(serverOf('[2001:db8::1]:465', '')).toEqual({ host: '[2001:db8::1]', port: 465 });
  expect(() => serverOf('', 'alex@outlook.com')).toThrow('Microsoft');
  expect(() => serverOf('', 'alex@example.com')).toThrow('Enter it under Server');
});
it('writes correct headers', () => {
  const long = `Größe of 写真 😀 ${'very '.repeat(20)}long`;
  expect(decoded(headerText(long))).toBe(long);
  expect(
    headerText(long)
      .split('\r\n')
      .every((line) => line.length <= 76),
  ).toBe(true);
  expect(headerText('one\r\nBcc: sam@example.com')).toBe('one Bcc: sam@example.com');
  expect(dateText(new Date(Date.UTC(2027, 0, 1, 7, 5, 9)))).toBe('Fri, 1 Jan 2027 07:05:09 +0000');
  const mail = mailOf(several, { from: base.from, to: [base.to] });
  expect(mail.split('\r\n').every((line) => line.length <= 998)).toBe(true);
  expect(mail).toContain('X-Priority: 1');
  expect(mailOf(over, { from: base.from, to: [base.to] })).toContain('References: <issue-1.issue@example.com>');
});
