import { beszel } from './tools/beszel.ts';
import { dashy } from './tools/dashy.ts';
import { dockge } from './tools/dockge.ts';
import { glance } from './tools/glance.ts';
import { heimdall } from './tools/heimdall.ts';
import { homarr } from './tools/homarr.ts';
import { homarrOld } from './tools/homarr-old.ts';
import { homepage } from './tools/homepage.ts';
import { labels } from './tools/labels.ts';
import { portainer } from './tools/portainer.ts';
import { diun, watchtower, wud } from './tools/updaters.ts';
import { uptimeKuma } from './tools/uptime-kuma.ts';
import type { Tool } from './types.ts';

export const tools: Tool[] = [
  labels,
  homepage,
  uptimeKuma,
  homarr,
  homarrOld,
  portainer,
  dockge,
  watchtower,
  wud,
  diun,
  dashy,
  heimdall,
  glance,
  beszel,
];
