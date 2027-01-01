import { type AnyLab, listAll } from '../api/client.ts';
import { type Raw, type Thing, timeOf } from '../api/objects.ts';
import { pathOf, resources } from '../api/resources.ts';

const FIRST_BYTES = 4000;
const FIRST_LINES = 20;

const timeOfEvent = ({ series, lastTimestamp, eventTime, metadata }: Raw) =>
  timeOf(series?.lastObservedTime ?? lastTimestamp ?? eventTime ?? metadata?.creationTimestamp) ?? 0;

export const lineOfEvent = ({ involvedObject = {}, reason, message }: Raw) =>
  `${involvedObject.kind} ${involvedObject.name}: ${reason}, ${String(message ?? '').trim()}`;

export class EventLines {
  readonly #lab: AnyLab;
  readonly #space: string | undefined;
  readonly #since: number;
  readonly #told = new Set<string>();

  constructor(lab: AnyLab, space: string | undefined, since: number) {
    this.#lab = lab;
    this.#space = space;
    this.#since = since;
  }

  async tell(names: ReadonlySet<string>): Promise<void> {
    const events = await listAll(this.#lab, resources.events, { space: this.#space }).catch((): Thing[] => []);
    const fresh = (events as Raw[])
      .filter((event) => names.has(event.involvedObject?.name) && timeOfEvent(event) >= this.#since - 2000)
      .sort((a, b) => timeOfEvent(a) - timeOfEvent(b));
    for (const event of fresh) {
      const line = lineOfEvent(event);
      if (this.#told.has(line)) continue;
      this.#told.add(line);
      this.#lab.print(line, event.type === 'Warning' ? 'warn' : undefined);
    }
  }
}

export async function tellFirstLines(lab: AnyLab, pod: { space: string; name: string }, container: string) {
  const query = { container, limitBytes: FIRST_BYTES };
  const answer = await lab.fetch(pathOf(resources.pods, pod.space, pod.name, 'log'), { query }).catch(() => undefined);
  if (!answer?.ok) return;
  const text = await answer.text();
  const whole = text.length < FIRST_BYTES ? text : text.slice(0, text.lastIndexOf('\n'));
  const lines = whole.split('\n').filter((line) => line.trim());
  if (lines.length > 0)
    lab.print(
      lines
        .slice(0, FIRST_LINES)
        .map((line) => `${pod.name}  | ${line}`)
        .join('\n'),
    );
}

export class PodOutput {
  readonly #lab: AnyLab;
  #told = 0;
  text = '';

  constructor(lab: AnyLab) {
    this.#lab = lab;
  }

  async read(space: string, pod: string | undefined, ended = false): Promise<void> {
    if (!pod) return;
    const answer = await this.#lab.fetch(pathOf(resources.pods, space, pod, 'log')).catch(() => undefined);
    if (!answer?.ok) return;
    this.text = await answer.text();
    const lines = this.text.split('\n');
    if (!ended) lines.pop();
    const fresh = lines.slice(this.#told);
    if (fresh.length > 0) this.#lab.print(fresh.join('\n'));
    this.#told = Math.max(this.#told, lines.length);
  }
}
