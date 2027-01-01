export type Level = 0 | 1 | 2 | 3 | 4;
export interface Cell {
  level: Level;
  tone?: string;
}
