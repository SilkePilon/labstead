import { BAYER8 } from './engine';

export function installDissolve() {
  const levels = Array.from({ length: 8 }, (_, i) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 8;
    const c = canvas.getContext('2d')!;
    BAYER8.forEach((v, at) => {
      if (v < (i + 1) / 9) c.fillRect(at % 8, Math.floor(at / 8), 1, 1);
    });
    const big = document.createElement('canvas');
    big.width = big.height = 16;
    const b = big.getContext('2d')!;
    b.imageSmoothingEnabled = false;
    b.drawImage(canvas, 0, 0, 16, 16);
    return `url(${big.toDataURL()})`;
  });
  const frames = levels.map((url, i) => `${((i / 8) * 100).toFixed(2)}% { mask-image: ${url}; }`).join(' ');
  const back = levels
    .map((url, i) => `${(((i + 1) / 8) * 100).toFixed(2)}% { mask-image: ${levels[7 - i]}; }`)
    .join(' ');
  const style = document.createElement('style');
  style.textContent = `
    @keyframes condense { ${frames} 100% { mask-image: none; } }
    @keyframes evaporate { 0% { mask-image: none; } ${back} }
    :root { --veil: ${levels[6]}; ${levels.map((url, i) => `--d${i + 1}: ${url};`).join(' ')} }
  `;
  document.head.append(style);
}
