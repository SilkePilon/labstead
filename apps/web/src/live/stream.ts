import type { Trouble } from '@labstead/protocol';
import { CallFault, signedOut } from './call';

export interface StreamEvent {
  name: string;
  data: unknown;
}
export function readEvent(block: string): StreamEvent | null {
  let name = 'message';
  const data: string[] = [];
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) name = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
  }
  return data.length ? { name, data: JSON.parse(data.join('\n')) } : null;
}

export async function* readStream(path: string, signal: AbortSignal): AsyncGenerator<StreamEvent> {
  const answer = await fetch(path, { signal, headers: { accept: 'text/event-stream' } }).catch((error) => {
    if (signal.aborted) throw error;
    throw new CallFault(0, {});
  });
  if (!answer.ok || !answer.body) {
    if (answer.status === 401) signedOut();
    throw new CallFault(answer.status, (await answer.json().catch(() => ({}))) as Partial<Trouble>);
  }
  const reader = answer.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    text += value.replaceAll('\r\n', '\n');
    for (let end = text.indexOf('\n\n'); end >= 0; end = text.indexOf('\n\n')) {
      const event = readEvent(text.slice(0, end));
      text = text.slice(end + 2);
      if (event) yield event;
    }
  }
}
