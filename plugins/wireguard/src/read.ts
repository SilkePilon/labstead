import type { Any } from '../../_arr/api.ts';

export interface Peer {
  key: string;
  card: string;
  name?: string;
  routes: string[];
  handshake?: number;
  received: number;
  sent: number;
}

const MARK = '--names--';
const script = `PATH="$PATH:/usr/sbin:/usr/local/sbin:/usr/local/bin:/sbin"
command -v wg >/dev/null 2>&1 || exit 127
wg show all dump | awk -F '\\t' 'NF == 9 { print $1 "\\t" $2 "\\t" $5 "\\t" $6 "\\t" $7 "\\t" $8 }' || exit 1
echo '${MARK}'
for file in /etc/wireguard/*.conf /config/wg_confs/*.conf; do
  [ -r "$file" ] && awk '/[Pp]rivate[Kk]ey|[Pp]re[Ss]hared[Kk]ey/ { next } /^[ \\t]*(#|\\[|PublicKey|;)/ { print }' "$file"
done
for file in /config/peer*/publickey-*; do
  [ -r "$file" ] && { echo '[Peer]'; echo "# $(basename "$(dirname "$file")" | sed 's/^peer_//')"; echo "PublicKey = $(cat "$file")"; }
done
true
`;
const others = /^(wt\d|utun|tailscale|flannel|cilium|kilo|nordlynx)/;
const noise =
  /^(begin|end)?_?peer\b[:\s]*|^(begin|end)_peer\s+|^(client|name|friendly_name|friendly_json)\b\s*[:=]?\s*|^#+\s*/i;

export function readNames(text: string): Map<string, string> {
  const names = new Map<string, string>();
  let comment: string | undefined;
  let inside = false;
  for (const row of text.split('\n')) {
    const line = row.trim();
    if (/^\[peer\]/i.test(line)) {
      if (inside) comment = undefined;
      inside = true;
    } else if (/^\[/.test(line)) {
      inside = false;
      comment = undefined;
    } else if (/^[#;]/.test(line)) {
      if (/^#+\s*end[\s_]/i.test(line)) continue;
      const clean = line
        .replace(/^[#;\s]+|[#\s]+$/g, '')
        .replace(noise, '')
        .replace(/^begin\s+/i, '')
        .replace(/\s\([\w-]+\)$/, '')
        .trim();
      if (clean && clean.length <= 64 && !/\s=\s/.test(clean)) comment = clean;
    } else {
      const key = /^PublicKey\s*=\s*(\S+)/i.exec(line)?.[1];
      if (!key) continue;
      if (comment) names.set(key, comment);
      comment = undefined;
      inside = false;
    }
  }
  return names;
}

export function readPeers(out: string): Peer[] {
  const [dump = '', texts = ''] = out.split(MARK);
  const names = readNames(texts);
  return dump.split('\n').flatMap((line) => {
    const [card, key, allowed = '', handshake, received, sent] = line.split('\t');
    if (!card || !key || others.test(card)) return [];
    const seconds = Number(handshake);
    return [
      {
        card,
        key,
        name: names.get(key),
        routes: allowed === '(none)' ? [] : allowed.split(',').filter(Boolean),
        handshake: seconds > 0 ? seconds * 1000 : undefined,
        received: Number(received) || 0,
        sent: Number(sent) || 0,
      },
    ];
  });
}

export async function askPlace(lab: Any, id: string): Promise<Peer[] | undefined> {
  const ask = (root: boolean) => lab.run(id, 'sh', { input: script, root, timeout: '15s' });
  const first = await ask(true).catch(() => ask(false));
  const answer = first.code === 1 ? await ask(false) : first;
  return answer.code === 0 ? readPeers(answer.out) : undefined;
}
