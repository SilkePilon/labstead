import { HostError, type Socket } from '@labstead/sdk';
import type { CameraLab } from './options.ts';

const PATIENCE = '5s';

async function hears(socket: Socket, topic: string, payload: string): Promise<boolean> {
  for await (const part of socket) {
    const text = typeof part === 'string' ? part : new TextDecoder().decode(part);
    const told = JSON.parse(text) as { topic?: string; payload?: unknown };
    if (told.topic === topic && told.payload === payload) return true;
  }
  return false;
}

export async function record(lab: CameraLab, camera: string, on: boolean): Promise<void> {
  const payload = on ? 'ON' : 'OFF';
  const socket = await lab.socket('/ws');
  try {
    const heard = hears(socket, `${camera}/recordings/state`, payload);
    await socket.send(JSON.stringify({ topic: `${camera}/recordings/set`, payload }));
    const isDone = await Promise.race([heard, lab.sleep(PATIENCE).then(() => false)]);
    if (!isDone) throw new HostError('service', `Frigate did not ${on ? 'start' : 'stop'} the recording`);
  } finally {
    socket.close();
  }
  lab.refresh('cameras');
}
