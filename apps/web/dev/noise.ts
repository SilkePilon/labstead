const spin = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};
export function noise(x: number, seed: number) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return spin(i + seed * 57.3) * (1 - u) + spin(i + 1 + seed * 57.3) * u;
}
export function seedOf(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0) % 997;
}
const STEP = 5000;
const BLOCK = 34;
const START = Date.UTC(2026, 0, 1);
export function wave(name: string, time: number, base: number, swing = 0.5, bump = 1.8) {
  const seed = seedOf(name);
  const n = (time - START) / STEP;
  let value = base * (1 + swing * (noise(n * 0.21, seed) - 0.5) * 1.5 + swing * (noise(n * 0.9, seed + 3) - 0.5) * 0.7);
  for (const block of [Math.floor(n / BLOCK) - 1, Math.floor(n / BLOCK), Math.floor(n / BLOCK) + 1]) {
    const centre = (block + 0.25 + noise(block + 70, seed + 11) * 0.5) * BLOCK;
    const wide = 1.6 + noise(block + 33, seed + 7) * 2.6;
    value += base * bump * (0.42 + 0.58 * noise(block + 12, seed + 5)) * Math.exp(-(((n - centre) / wide) ** 2));
  }
  return Math.max(0, value);
}
