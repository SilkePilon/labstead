import type { UpdateSize, UpdateTarget, UpdateType } from '@labstead/protocol';
import type { app, Item, machine, part, platform, update } from '@labstead/sdk';
import type { ChartRef } from './charts/ref.ts';
import type { Signals } from './notes/signals.ts';
import type { ImageRef } from './registry/ref.ts';

export type App = Item<typeof app>;
export type Part = Item<typeof part>;
export type Machine = Item<typeof machine>;
export type Platform = Item<typeof platform>;
export type Reported = Item<typeof update>;

export interface RunningImage {
  ref: ImageRef;
  source: string;
  tag: string;
  digest?: string;
  parts: string[];
}
export interface Wanted {
  id: string;
  target: UpdateTarget;
  type: UpdateType;
  app?: string;
  main: boolean;
  source: string;
  tag: string;
  images: RunningImage[];
  chart?: ChartRef;
  archs: string[];
  machines: string[];
  print: string;
}

export type Lane = 'small' | 'major';
export interface NotesFound {
  text: string[];
  link?: string;
  signals: Signals;
  releases: number;
}
export interface OfferImage {
  source: string;
  image: string;
  tag: string;
  digest: string;
  archs: string[];
  download: number | null;
}
export interface Offer {
  lane: Lane;
  size: UpdateSize;
  tag: string;
  installed: string;
  available: string;
  releasedAt: number | null;
  seenAt: number;
  images: OfferImage[];
  chart?: { version: string; kube?: string };
  notes: NotesFound | null;
  repo?: string;
  lostEnv: string[];
  aboveLatest: boolean;
  docs?: string;
  oneway?: boolean;
  lastFirst?: boolean;
}
export interface Found {
  print: string;
  installed: string;
  offers: Offer[];
  tracking: 'version' | 'digest';
  repo?: string;
  held?: string;
  missing?: number;
  retired?: { text: string; note?: string };
}
