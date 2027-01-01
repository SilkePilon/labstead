import type { Any } from '../../_media/api.ts';

const MINUTE = 60_000;
const MOST_ACTIVE = 200;
const MOST_NEW = 500;

export interface Decision {
  id: number;
  duration: string;
  origin?: string;
  scope: string;
  value: string;
  scenario: string;
  simulated?: boolean;
}
export interface Alert {
  id: number;
  created_at: string;
  scenario: string;
  events_count: number;
  simulated?: boolean;
  source: { cn?: string; as_name?: string; value?: string };
  events?: { meta?: { key: string; value: string }[] }[] | null;
  decisions?: Decision[] | null;
}

const readAlerts = async (lab: Any, query: Record<string, string | number | boolean>) =>
  (await lab.get<Alert[] | null>('/v1/alerts', { query: { include_capi: false, ...query } })) ?? [];

export const readActive = (lab: Any) => readAlerts(lab, { has_active_decision: true, limit: MOST_ACTIVE });

const isByHand = ({ decisions }: Alert) => decisions?.length && decisions.every(({ origin }) => origin === 'cscli');

export async function readSince(lab: Any, time: number): Promise<Alert[]> {
  const since = `${Math.ceil((Date.now() - time) / MINUTE) + 1}m`;
  return (await readAlerts(lab, { since, limit: MOST_NEW })).filter((alert) => !isByHand(alert));
}
