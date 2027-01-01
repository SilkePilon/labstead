import { HostError, type Item } from '@labstead/sdk';
import type { BuilderLab } from './options.ts';

const colors = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
const wrong = /\berror\b|failed/i;
const LONGEST = 200;

const plain = (text: string) => text.replaceAll('\\033', String.fromCharCode(27)).replace(colors, '').trim();
const percentIn = (line: string) => {
  const found = /(\d{1,3}(?:\.\d+)?)\s?%/.exec(line)?.[1];
  return found === undefined ? undefined : Math.min(100, Number(found));
};

async function build(lab: BuilderLab, command: 'compile' | 'upload', configuration: string, text: string) {
  lab.step(text);
  const socket = await lab.socket(`/${command}`);
  let reason = '';
  let told = -1;
  try {
    const order = { type: 'spawn', configuration, ...(command === 'upload' ? { port: 'OTA' } : {}) };
    socket.send(JSON.stringify(order)).catch(() => undefined);
    for await (const part of socket) {
      const frame = typeof part === 'string' ? part : new TextDecoder().decode(part);
      const { event, data = '', code } = JSON.parse(frame) as { event: string; data?: string; code?: number };
      if (event === 'exit') {
        if (code === 0) return;
        throw new HostError('service', reason || `ESPHome could not ${command} the firmware`);
      }
      const line = plain(data);
      if (wrong.test(line)) reason = line.slice(0, LONGEST);
      const percent = percentIn(line);
      if (percent !== undefined && Math.round(percent) !== told) {
        told = Math.round(percent);
        lab.step(text, percent);
      }
    }
  } finally {
    socket.close();
  }
  throw new HostError('connect', 'ESPHome closed the connection');
}

export async function install(lab: BuilderLab, { id }: Item): Promise<void> {
  await build(lab, 'compile', id, 'Compiling…');
  await build(lab, 'upload', id, 'Installing…');
  lab.refresh('nodes');
}
