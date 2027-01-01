export interface Agent {
  id: string;
  name: string;
  logo: string | null;
  commands: (address: string, token: string | null) => string[];
}
const KEY = 'HOMELAB_TOKEN';
export const agents: Agent[] = [
  {
    id: 'claude',
    name: 'Claude Code',
    logo: 'claude-ai',
    commands: (address, token) =>
      token
        ? [`claude mcp add --scope user --transport http homelab ${address} --header "Authorization: Bearer ${token}"`]
        : [`claude mcp add --scope user --transport http homelab ${address}`, 'claude mcp login homelab'],
  },
  {
    id: 'codex',
    name: 'Codex',
    logo: 'openai-light',
    commands: (address, token) =>
      token
        ? [`export ${KEY}=${token}`, `codex mcp add homelab --url ${address} --bearer-token-env-var ${KEY}`]
        : [`codex mcp add homelab --url ${address}`, 'codex mcp login homelab'],
  },
  {
    id: 'antigravity',
    name: 'Antigravity',
    logo: 'google-gemini',
    commands: (address, token) =>
      token
        ? [`agy mcp add --type http --header "Authorization: Bearer ${token}" homelab ${address}`]
        : [`agy mcp add --type http homelab ${address}`],
  },
  {
    id: 'other',
    name: 'Other',
    logo: null,
    commands: (address, token) => (token ? [address, `Authorization: Bearer ${token}`] : [address]),
  },
];

const ROOM = 'agent-sign-in';
export function tellArrival() {
  const room = new BroadcastChannel(ROOM);
  room.postMessage('asked');
  room.close();
}
export function onArrival(run: () => void) {
  const room = new BroadcastChannel(ROOM);
  room.onmessage = run;
  return () => room.close();
}
