import { mint, mount, type Paint, pass8, type Rgb, ramp, shade, still, WHITE } from './engine';

const seconds = () => performance.now() / 1000;
const CALM = 1.1;

export function tide(host: HTMLElement, first: Rgb, count: number) {
  let tones = ramp(first);
  let at = -1;
  let since = seconds();
  let cheer = Infinity;
  let turned = false;
  let front = 0;
  let calm = 0;
  let last = seconds();
  let id = 0;
  let asleep = false;

  const paint: Paint = (frame) => {
    const { width, height } = frame;
    const t = seconds();
    const edge = at < 0 ? -99 : front * (width + 14);
    const done = at >= count;
    const wave = t > cheer ? (t - cheer) / 1.1 : -1;
    const crest = wave * (width + 110) - 55;
    const awake = 1 - calm;
    const roll = Array.from(
      { length: width },
      (_, x) => [Math.sin(x * 0.045 - t * 1.7), Math.cos(x * 0.045 - t * 1.7)] as const,
    );
    for (let y = 0; y < height; y++) {
      const v = (y + 0.5) / height;
      const lean = (Math.min(6, height * 0.24) * Math.sin(v * 3.4 + t * 1.7) + 1.4 * Math.sin(v * 9 - t * 4.4)) * awake;
      const phase = 1.5 * Math.sin(v * 3.2 + t * 0.7);
      const turnSin = Math.sin(phase);
      const turnCos = Math.cos(phase);
      const deep = 0.12 + 0.2 * v * v;
      const rock = 0.09 * (0.3 + 0.7 * v);
      const rest = 0.16 + 0.3 * v ** 1.8;
      for (let x = 0; x < width; x++) {
        const far = edge + lean - x;
        if (far < -34) {
          frame.dot(x, y, WHITE, 0.045);
          continue;
        }
        let level: number;
        if (far <= 0) level = 0.5 * Math.exp(far / 6);
        else {
          const [s, c] = roll[x]!;
          level = deep + rock * (1 + s * turnCos + c * turnSin);
          if (far < 90) level += 0.72 * Math.exp(-far / 16);
        }
        level += (rest - level) * calm;
        const behind = crest - x + lean;
        if (wave >= 0 && Math.abs(behind) < 80) level += 0.4 * Math.exp(-((behind / 30) ** 2));
        const green = turned || (wave >= 0 && pass8(x, y, (behind + 34) / 40));
        if (!shade(frame, green ? mint : tones, x, y, level * 0.94)) frame.dot(x, y, WHITE, 0.045);
      }
    }
    if (done && t - since > 0.3) return;
    if (at < 0) return;
    for (let i = 0; i < 14; i++) {
      const run = (t * (0.7 + (i % 5) * 0.16) + i * 0.377) % 1;
      const x = Math.round(edge + 3 + run * (16 + (i % 4) * 8));
      const y = Math.round(((i * 0.618) % 1) * (height - 1) + Math.sin(t * 3 + i * 1.9));
      if (pass8(x * 3 + i, y * 5, (1 - run) * 0.9)) frame.dot(x, y, tones[run < 0.35 ? 4 : run < 0.7 ? 3 : 2]!, 0.95);
    }
  };
  const canvas = mount(host, () => paint, false);
  const step = () => {
    const t = seconds();
    const pass = Math.min(0.1, t - last);
    last = t;
    const part = 1 - Math.exp(-(t - since) / 0.85);
    const goal = at >= count ? 1.1 : at < 0 ? 0 : (at + 0.1 + 0.8 * part) / count;
    front += (goal - front) * (1 - Math.exp(-pass * 6));
    if (at >= count && t - since > 0.8) calm = Math.min(1, calm + pass / CALM);
    if (t - cheer > 1.8) {
      cheer = Infinity;
      turned = true;
    }
    canvas.draw();
    const busy = at >= count ? calm < 1 || cheer < Infinity : at >= 0;
    id = busy ? requestAnimationFrame(step) : 0;
  };
  const go = () => {
    last = seconds();
    if (!id) id = requestAnimationFrame(step);
  };
  return {
    to(next: number) {
      if (next === at) return;
      const fresh = at < 0;
      at = next;
      since = seconds();
      if (next < count) {
        turned = false;
        cheer = Infinity;
      }
      if (next < 0) return canvas.draw();
      if (still() || (fresh && next >= count)) {
        front = next >= count ? 1.1 : (next + 0.6) / count;
        calm = next >= count ? 1 : 0;
        since -= 9;
        asleep = true;
        canvas.draw();
        return;
      }
      calm = 0;
      asleep = false;
      go();
    },
    cheer(delay = 0) {
      if (still() || asleep) {
        turned = true;
        canvas.draw();
        return;
      }
      cheer = seconds() + delay;
      go();
    },
    tone(next: Rgb) {
      tones = ramp(next);
      canvas.draw();
    },
    stop() {
      cancelAnimationFrame(id);
      canvas.stop();
    },
  };
}
