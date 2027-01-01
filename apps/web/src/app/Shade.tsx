import { Dither } from '../dither/charts';
import { type Paint, pass8 } from '../dither/engine';

const shade: Paint = (frame) => {
  const { width, height } = frame;
  for (let y = 0; y < height; y++) {
    const level = ((y + 0.5) / height) ** 0.85 * 1.12;
    for (let x = 0; x < width; x++) if (pass8(x, y, level)) frame.dot(x, y, [10, 10, 10]);
  }
};
export const Shade = () => <Dither paint={shade} className="dock-shade" />;
