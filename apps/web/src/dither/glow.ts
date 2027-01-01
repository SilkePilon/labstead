import { BAYER8, type Rgb, ramp, still } from './engine';

const SHADER = `#version 300 es
precision highp float;
uniform vec2 res;
uniform float cell;
uniform vec2 centre;
uniform vec2 reach;
uniform float peak;
uniform vec3 tones[5];
uniform float ring;
uniform float ringLevel;
uniform vec2 from;
uniform float front;
uniform float edge;
uniform float spark;
out vec4 ink;
const float B[64] = float[64](${BAYER8.map((v) => v.toFixed(7)).join(',')});
void main() {
  vec2 c = floor(vec2(gl_FragCoord.x, res.y - gl_FragCoord.y) / cell);
  vec2 size = floor(res / cell);
  vec2 d = (c - size * centre) / (size * reach);
  float far = length(d);
  float s = 1.0 - far;
  float base = s > 0.0 ? s * s * (1.6 - 0.6 * s) * peak * 5.0 : 0.0;
  float wave = ringLevel * exp(-pow((far - ring) / 0.16, 2.0));
  if (front >= 0.0) {
    float near = (front - distance(c, from)) / edge;
    float k = clamp(near, 0.0, 1.0);
    base *= k * k * (3.0 - 2.0 * k);
    wave += spark * (near < 0.6 ? exp(-pow((near - 0.6) / 0.3, 2.0)) : exp((0.6 - near) / 2.2));
  }
  float level = base + wave;
  if (level <= 0.0) { ink = vec4(0.0); return; }
  float limit = B[int(mod(c.y, 8.0)) * 8 + int(mod(c.x, 8.0))];
  int shade = int(floor(level)) + (fract(level) > limit ? 1 : 0);
  if (shade < 1) { ink = vec4(0.0); return; }
  ink = vec4(tones[min(shade, 5) - 1] / 255.0, 1.0);
}`;
const VERTEX = `#version 300 es
in vec2 at;
void main() { gl_Position = vec4(at, 0.0, 1.0); }`;

export interface Look {
  tone: Rgb;
  peak: number;
  x: number;
  y: number;
  wide: number;
  tall: number;
}

const TURN = 1500;
const ease = (t: number) => 1 - (1 - t) ** 4;

export function mountGlow(canvas: HTMLCanvasElement, first: Look) {
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    alpha: true,
    premultipliedAlpha: true,
    preserveDrawingBuffer: true,
  });
  const flat = gl ? null : canvas.getContext('2d');
  let look = first;
  let shown = {
    tones: ramp(first.tone),
    peak: still() ? first.peak : 0,
    x: first.x,
    y: first.y,
    wide: first.wide,
    tall: first.tall,
  };
  let from = shown;
  let started = 0;
  let length = 0;
  let ring = 0;
  let ringStart = 0;
  let frame = 0;
  let turn: { at: number; x: number; y: number } | null = null;

  let place: Record<string, WebGLUniformLocation | null> = {};
  if (gl) {
    const build = (type: number, source: string) => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      return shader;
    };
    const program = gl.createProgram()!;
    gl.attachShader(program, build(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, build(gl.FRAGMENT_SHADER, SHADER));
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(program, 'at');
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    place = Object.fromEntries(
      ['res', 'cell', 'centre', 'reach', 'peak', 'tones', 'ring', 'ringLevel', 'from', 'front', 'edge', 'spark'].map(
        (n) => [n, gl.getUniformLocation(program, n)],
      ),
    );
  }

  const cellSize = () => Math.max(1, Math.round(2 * (window.devicePixelRatio || 1)));

  const spread = (time: number) => {
    if (!turn) return { x: 0, y: 0, front: -1, edge: 1, spark: 0 };
    const cell = cellSize();
    const dpr = window.devicePixelRatio || 1;
    const [w, h] = [canvas.width / cell, canvas.height / cell];
    const [x, y] = [(turn.x * dpr) / cell, (turn.y * dpr) / cell];
    const reach = Math.max(Math.hypot(x, y), Math.hypot(w - x, y), Math.hypot(x, h - y), Math.hypot(w - x, h - y));
    const t = Math.max(0, Math.min(1, (time - turn.at) / TURN));
    const wide = reach * 0.42;
    const part = 1 - (1 - t) ** 2.1;
    return { x, y, front: part * (reach + wide), edge: wide, spark: 2.1 * (1 - t) ** 1.5 * Math.min(1, t * 6) };
  };

  const paintFlat = (level: number, time: number) => {
    if (!flat) return;
    const cell = cellSize();
    const w = Math.floor(canvas.width / cell);
    const h = Math.floor(canvas.height / cell);
    const image = flat.createImageData(canvas.width, canvas.height);
    const px = new Uint32Array(image.data.buffer);
    const lit = spread(time);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const far = Math.hypot((x - w * shown.x) / (w * shown.wide), (y - h * shown.y) / (h * shown.tall));
        const s = 1 - far;
        let value = s > 0 ? s * s * (1.6 - 0.6 * s) * shown.peak * 5 : 0;
        if (lit.front >= 0) {
          const near = (lit.front - Math.hypot(x - lit.x, y - lit.y)) / lit.edge;
          const k = Math.max(0, Math.min(1, near));
          value =
            value * k * k * (3 - 2 * k) +
            lit.spark * (near < 0.6 ? Math.exp(-(((near - 0.6) / 0.3) ** 2)) : Math.exp((0.6 - near) / 2.2));
        }
        value += level * Math.exp(-(((far - ring) / 0.16) ** 2));
        const shade = Math.floor(value) + (value % 1 > BAYER8[(y & 7) * 8 + (x & 7)]! ? 1 : 0);
        if (shade < 1) continue;
        const [r, g, b] = shown.tones[Math.min(shade, 5) - 1]!;
        const color = (255 << 24) | (Math.round(b) << 16) | (Math.round(g) << 8) | Math.round(r);
        for (let j = 0; j < cell; j++)
          px.fill(color, (y * cell + j) * canvas.width + x * cell, (y * cell + j) * canvas.width + (x + 1) * cell);
      }
    flat.putImageData(image, 0, 0);
  };

  const paint = (level = 0, time = performance.now()) => {
    if (!canvas.width || !canvas.height) return;
    if (!gl) return paintFlat(level, time);
    const lit = spread(time);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(place.res!, canvas.width, canvas.height);
    gl.uniform1f(place.cell!, cellSize());
    gl.uniform2f(place.centre!, shown.x, shown.y);
    gl.uniform2f(place.reach!, shown.wide, shown.tall);
    gl.uniform1f(place.peak!, shown.peak);
    gl.uniform3fv(place.tones!, shown.tones.flat());
    gl.uniform1f(place.ring!, ring);
    gl.uniform1f(place.ringLevel!, level);
    gl.uniform2f(place.from!, lit.x, lit.y);
    gl.uniform1f(place.front!, lit.front);
    gl.uniform1f(place.edge!, lit.edge);
    gl.uniform1f(place.spark!, lit.spark);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const step = (time: number) => {
    frame = 0;
    const t = length ? Math.min(1, (time - started) / length) : 1;
    const e = ease(t);
    const lerp = (a: number, b: number) => a + (b - a) * e;
    const tones = ramp(look.tone);
    shown = {
      tones: tones.map((tone, i) => tone.map((v, k) => lerp(from.tones[i]![k]!, v)) as unknown as Rgb),
      peak: lerp(from.peak, look.peak),
      x: lerp(from.x, look.x),
      y: lerp(from.y, look.y),
      wide: lerp(from.wide, look.wide),
      tall: lerp(from.tall, look.tall),
    };
    let level = 0;
    if (ringStart) {
      const r = (time - ringStart) / 1500;
      ring = r * 1.5;
      level = r < 1 ? 1.7 * (1 - r) ** 1.4 : 0;
      if (r >= 1) ringStart = 0;
    }
    if (turn && time - turn.at >= TURN) turn = null;
    paint(level, time);
    if (t < 1 || ringStart || turn) frame = requestAnimationFrame(step);
  };
  const run = () => {
    if (!frame) frame = requestAnimationFrame(step);
  };

  const fit = () => {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width === w && canvas.height === h) return;
    canvas.width = w;
    canvas.height = h;
    paint();
  };
  const sizes = new ResizeObserver(fit);
  sizes.observe(canvas);
  fit();

  const go = (next: Look, ms: number) => {
    from = shown;
    look = next;
    started = performance.now();
    length = still() ? 0 : ms;
    run();
  };
  go(first, 1100);

  return {
    set: (next: Look) => go(next, 700),
    turnOn(x: number, y: number, next: Look) {
      if (still()) return go(next, 0);
      turn = { at: performance.now(), x, y };
      go(next, 0);
    },
    pulse() {
      if (still()) return;
      ringStart = performance.now();
      run();
    },
    stop() {
      sizes.disconnect();
      cancelAnimationFrame(frame);
    },
  };
}
