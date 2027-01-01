const GAP = 8;
export function squares(width: number, height: number, count: number) {
  let best = { columns: 5, rows: 1 };
  let least = Infinity;
  for (let columns = 2; columns <= 16; columns++) {
    const side = (width - GAP * (columns - 1)) / columns;
    if (side < 44 || side > 64) continue;
    const rows = Math.max(1, Math.floor((height + GAP + 1) / (side + GAP)));
    const slack = Math.abs(height - rows * side - (rows - 1) * GAP);
    const cells = columns * rows;
    const loss = slack + Math.max(0, cells - count - 1) * 8 + Math.max(0, count - cells);
    if (loss < least) {
      least = loss;
      best = { columns, rows };
    }
  }
  return best;
}
