import { whyIdle } from './lab.ts';
import { startRegistry } from './registry.ts';

export default async function setup() {
  if (await whyIdle('docker')) return undefined;
  return startRegistry();
}
