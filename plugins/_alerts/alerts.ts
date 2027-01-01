export interface Alert {
  fingerprint?: string;
  labels?: Record<string, string>;
  annotations?: Record<string, string>;
  startsAt?: string;
  endsAt?: string;
  generatorURL?: string;
  dashboardURL?: string;
  panelURL?: string;
  status?: string | { state?: string; silencedBy?: string[]; inhibitedBy?: string[] };
}
export interface Open {
  id: string;
  name: string;
  level: 'look' | 'bad';
  why?: string;
  since: number;
  until?: number;
  link?: string;
}

const bad = /^(critical|page|error|emergency|fatal|disaster|high|p1|p2|sev1|sev2|1)$/i;
const unimportant = /^(none|info|informational|debug|ok)$/i;
const own = new Set(['alertname', 'severity', 'priority', 'level', 'grafana_folder', '__alert_rule_uid__']);
const places = ['instance', 'host', 'hostname', 'node', 'nodename', 'pod', 'container', 'service', 'job', 'name'];

const short = (text: string | undefined, most: number) => text?.replace(/\s+/g, ' ').trim().slice(0, most) || undefined;
const timeOf = (text: string | undefined) => {
  const time = text ? Date.parse(text) : Number.NaN;
  return time > 1e12 ? time : undefined;
};
const severityOf = ({ severity, priority, level }: Record<string, string>) => severity ?? priority ?? level ?? '';
const hashOf = (text: string) => {
  let one = 0x811c9dc5;
  let two = 0x1000193;
  for (let at = 0; at < text.length; at++) {
    one = Math.imul(one ^ text.charCodeAt(at), 0x01000193);
    two = Math.imul(two ^ text.charCodeAt(at), 0x5bd1e995);
  }
  return `${(one >>> 0).toString(16)}${(two >>> 0).toString(16)}`;
};
export const idOf = ({ fingerprint, labels = {} }: Alert) =>
  fingerprint ??
  hashOf(
    Object.entries(labels)
      .sort(([a], [b]) => a.localeCompare(b))
      .map((pair) => pair.join('='))
      .join('\n'),
  );

const spaced = (name: string) =>
  /[\s_-]/.test(name) || !/[a-z][A-Z]/.test(name)
    ? name
    : name
        .replace(/([a-z\d])([A-Z])/g, '$1 $2')
        .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
        .replace(/ ([A-Z])(?=[a-z])/g, (_, letter: string) => ` ${letter.toLowerCase()}`);

export function openOf(alert: Alert, now: number, link?: string): Open | undefined {
  const { labels = {}, annotations = {} } = alert;
  const severity = severityOf(labels);
  const name = labels.alertname ?? 'Alert';
  if (unimportant.test(severity) || name === 'Watchdog' || name === 'InfoInhibitor') return undefined;
  const title = short(annotations.summary ?? annotations.title, 120) ?? spaced(name);
  const place = places.map((key) => labels[key]).find(Boolean);
  const details = Object.entries(labels).filter(([key]) => !own.has(key));
  const why =
    short(annotations.description ?? annotations.message, 300) ??
    place ??
    short(details.map(([key, value]) => `${key} ${value}`).join(', '), 300);
  const since = timeOf(alert.startsAt) ?? now;
  const until = timeOf(alert.endsAt);
  return {
    id: idOf(alert),
    name: title,
    level: bad.test(severity) ? 'bad' : 'look',
    since: Math.min(since, now),
    ...(why && why !== title && { why }),
    ...(until && { until }),
    ...(link && { link }),
  };
}
export const isFiring = (alert: Alert, now: number) => {
  if (alert.status === 'resolved') return false;
  const end = timeOf(alert.endsAt);
  return end === undefined || end > now;
};
