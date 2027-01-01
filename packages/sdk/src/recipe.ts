export const shows = ['number', 'line', 'bars', 'graph', 'meter', 'list', 'button'] as const;
export type Show = (typeof shows)[number];
export const sizes = ['small', 'medium', 'large'] as const;
export type WidgetSize = (typeof sizes)[number];
export interface Recipe {
  title: string;
  reads: string;
  shows: Show[];
  filter?: string;
  sort?: 'highest' | 'lowest' | 'newest';
  total?: 'sum' | 'mean';
  size: WidgetSize;
  action?: string;
  period?: string;
}
