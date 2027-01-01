const drawn = /^(mdi|si|fa[bsrl]?)[-: ]|^(mdi|si|fas|far|fab|fa-solid|fa-brands|favicon|generative)\b/i;
const prefix = /^(auto-invert\s+)?(hl|sh|di|selfhst|dashboard-icons)[-:]/i;
const shared = /(dashboard-icons|selfhst\/icons)/;

export function logoOf(icon: unknown): string | undefined {
  if (typeof icon !== 'string') return undefined;
  const text = icon.trim();
  if (!text || drawn.test(text)) return undefined;
  if (/^(https?:|\/)/.test(text) && !shared.test(text)) return undefined;
  const file = text.replace(prefix, '').split(/[?#]/)[0]!.split('/').at(-1)!;
  const slug = file
    .replace(/\.(png|svg|webp|jpe?g|ico|avif)$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return slug || undefined;
}
