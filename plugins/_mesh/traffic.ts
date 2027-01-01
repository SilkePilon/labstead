interface Seen {
  at: number;
  received: number;
  sent: number;
}
const before = new Map<string, Seen>();

export function ratesOf(id: string, received: number, sent: number, now = Date.now()) {
  const last = before.get(id);
  before.set(id, { at: now, received, sent });
  if (!last || now <= last.at || received < last.received || sent < last.sent) return {};
  const seconds = (now - last.at) / 1000;
  return { upload: (received - last.received) / seconds, download: (sent - last.sent) / seconds };
}

const ALIVE = 200_000;
export const isAlive = (handshake: number | undefined, now = Date.now()) =>
  handshake !== undefined && now - handshake < ALIVE;
