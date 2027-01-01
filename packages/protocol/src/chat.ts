import type { TalkPart, TalkTurn } from './assistant.ts';

export interface ChatMark {
  talk: string;
  title: string;
  time: number;
  model?: TalkTurn['model'];
}
export type ChatChunk =
  | { type: 'start'; messageId: string; messageMetadata: ChatMark }
  | { type: 'text-start'; id: string }
  | { type: 'text-delta'; id: string; delta: string }
  | { type: 'text-end'; id: string }
  | { type: 'data-part'; id: string; data: Exclude<TalkPart, { type: 'text' }> }
  | { type: 'data-drop'; id: string; data: Record<string, never> }
  | { type: 'error'; errorText: string }
  | { type: 'finish'; messageMetadata: { state: TalkTurn['state'] } };

export interface ChatView extends ChatMark {
  turn: TalkTurn;
  ids: string[];
}

export function foldChat(view: ChatView | null, chunk: ChatChunk): ChatView | null {
  if (chunk.type === 'start') {
    const { model, time } = chunk.messageMetadata;
    return {
      ...chunk.messageMetadata,
      ids: [],
      turn: {
        id: chunk.messageId,
        from: 'assistant',
        parts: [],
        time,
        state: 'streaming',
        ...(model ? { model } : {}),
      },
    };
  }
  if (!view) return null;
  const { turn, ids } = view;
  const put = (id: string, change: (part: TalkPart | undefined) => TalkPart): ChatView => {
    const at = ids.indexOf(id);
    const parts = at < 0 ? [...turn.parts, change(undefined)] : turn.parts.with(at, change(turn.parts[at]));
    return { ...view, ids: at < 0 ? [...ids, id] : ids, turn: { ...turn, parts } };
  };
  switch (chunk.type) {
    case 'text-start':
      return put(chunk.id, () => ({ type: 'text', text: '' }));
    case 'text-delta':
      return put(chunk.id, (part) => ({
        type: 'text',
        text: (part?.type === 'text' ? part.text : '') + chunk.delta,
      }));
    case 'data-part':
      return put(chunk.id, () => chunk.data);
    case 'data-drop': {
      const at = ids.indexOf(chunk.id);
      if (at < 0) return view;
      return { ...view, ids: ids.toSpliced(at, 1), turn: { ...turn, parts: turn.parts.toSpliced(at, 1) } };
    }
    case 'error':
      return { ...view, turn: { ...turn, state: 'failed', fault: chunk.errorText } };
    case 'finish':
      return { ...view, turn: { ...turn, state: chunk.messageMetadata.state } };
    default:
      return view;
  }
}

export function chatReader() {
  let rest = '';
  let view: ChatView | null = null;
  return (text: string): ChatView | null => {
    const lines = (rest + text).split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) {
      if (line.startsWith('data: {')) view = foldChat(view, JSON.parse(line.slice(6)) as ChatChunk);
    }
    return view;
  };
}
