import type { Door } from './models.ts';

type Body = Record<string, unknown>;
type Message = Body & { role?: string; content?: unknown; reasoning_content?: string };

const chunksOf = (thinking: string, content: unknown) => [
  { type: 'thinking', thinking: [{ type: 'text', text: thinking }] },
  ...(typeof content === 'string' && content ? [{ type: 'text', text: content }] : []),
];
const thoughtOf = ({ reasoning_content: thought, ...message }: Message, way: Door['thinking']): Message => {
  if (!thought || way === 'none') return message;
  if (way === 'reasoning') return { ...message, reasoning: thought };
  if (way === 'chunks') return { ...message, content: chunksOf(thought, message.content) };
  return { ...message, reasoning_content: thought };
};

export function shaped(body: Body, { thinking, body: extra = {} }: Pick<Door, 'thinking' | 'body'>): Body {
  const messages = (body.messages as Message[] | undefined)?.map((message) => thoughtOf(message, thinking));
  const all = { ...body, ...(messages ? { messages } : {}), ...extra };
  return Object.fromEntries(Object.entries(all).filter(([name]) => extra[name] !== null));
}
