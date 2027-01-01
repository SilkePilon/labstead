import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { type ChatView, chatReader } from '@labstead/protocol';
import { createAssistant } from '../../../src/assistant/index.ts';
import { createHome } from '../home.ts';
import { type Case, cases, offers } from './cases.ts';
import { fillMore } from './data.ts';

const { values } = parseArgs({
  options: {
    api: { type: 'string', default: 'openai-compatible' },
    address: { type: 'string', default: 'http://127.0.0.1:17434' },
    model: { type: 'string', default: 'qwen3.5:4b' },
    only: { type: 'string' },
    out: { type: 'string' },
    times: { type: 'string', default: '1' },
    together: { type: 'string', default: '4' },
    effort: { type: 'string', default: 'none' },
    show: { type: 'boolean', default: false },
  },
});
const key = process.env.EVAL_KEY ?? 'none';
const numbers = (text: string) => (text.replace(/(\d),(?=\d{3})/g, '$1').match(/\d+(?:\.\d+)?/g) ?? []).map(Number);

interface Outcome {
  ask: string;
  ok: boolean;
  faults: string[];
  tools: string[];
  seconds: number;
  text: string;
}
async function tryCase(one: Case): Promise<Outcome> {
  const home = createHome({ api: values.api, models: [{ id: values.model, name: values.model, for: 'chat' }] });
  fillMore(home);
  const entry = home.plugins.loaded('brain')!.entry;
  entry.assistant!.paid = false;
  if (values.effort !== 'default') entry.assistant!.effort = values.effort as 'none';
  if (values.address && values.api === 'openai-compatible') entry.connect!.fields.address = { type: 'address' };
  const { connections } = home.plugins;
  home.plugins.connections = () =>
    connections().map((each) => (each.id === 'brain-1' ? { ...each, fields: { address: values.address } } : each));
  home.plugins.secret = () => key;
  home.put_({ mode: one.mode ?? 'ask' });
  const results: string[] = [];
  const used: string[] = [];
  const part = createAssistant(home);
  await part.start!(home);
  home.user('alex', 'admin');
  const from = performance.now();
  const answer = await home.api.routes.request('/api/chat', {
    method: 'POST',
    body: JSON.stringify({ text: one.ask, widgets: offers }),
    headers: { 'x-test': 'alex' },
  });
  const view = chatReader()(await answer.text()) as ChatView;
  const rows = home.db.all<{ messages: string }>("SELECT messages FROM assistant_turns WHERE from_who = 'assistant'");
  for (const message of rows.flatMap((row) => JSON.parse(row.messages) as { role: string; content: unknown }[])) {
    if (!Array.isArray(message.content)) continue;
    for (const part of message.content as {
      type: string;
      toolName?: string;
      input?: object;
      output?: { value: string };
    }[]) {
      if (part.type === 'tool-call') used.push(part.toolName!);
      if (part.type === 'tool-result') results.push(part.output!.value);
    }
  }
  const text = view.turn.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
  const faults: string[] = [];
  if (view.turn.fault) faults.push(view.turn.fault);
  for (const any of one.tools)
    if (!any.some((name) => used.includes(name))) faults.push(`none of ${any.join(', ')} was used`);
  for (const says of one.says) if (!says.test(text)) faults.push(`does not say ${says}`);
  for (const never of one.never ?? []) if (never.test(text)) faults.push(`says ${never}`);
  const known = new Set(numbers(`${results.join(' ')} ${one.ask} ${new Date().getFullYear()}`));
  const near = (value: number) =>
    [...known].some((other) => other === value || Math.round(other) === value || Math.abs(other - value) < 0.051);
  const strange = numbers(text).filter((value) => value > 12 && !near(value));
  if (strange.length) faults.push(`numbers that no tool gave: ${strange.join(', ')}`);
  const tasks = home.tasks.list();
  if (one.acts === 'nothing' && tasks.length) faults.push('started an action');
  if (one.acts && one.acts !== 'nothing') {
    const { action, id } = one.acts;
    if (!tasks.some((task) => task.action === action && task.on?.id === id))
      faults.push(`did not start ${action} on ${id}`);
  }
  if (tasks.some((task) => task.state !== 'approval' && task.on?.id === 'jellyfin' && one.mode === 'full'))
    faults.push('acted on something else');
  if (/\*\*|^#|\|.*\|/m.test(text)) faults.push('uses markup');
  return {
    ask: one.ask,
    ok: !faults.length,
    faults,
    tools: used,
    seconds: Math.round((performance.now() - from) / 100) / 10,
    text,
  };
}

const outcomes: Outcome[] = [];
const wanted = cases.filter((each) => !values.only || each.ask.toLowerCase().includes(values.only.toLowerCase()));
const left = Array.from({ length: Number(values.times) }, () => wanted).flat();
const worker = async () => {
  for (let one = left.shift(); one; one = left.shift()) {
    const { ask } = one;
    const outcome = await tryCase(one).catch(
      (error): Outcome => ({ ask, ok: false, faults: [String(error)], tools: [], seconds: 0, text: '' }),
    );
    outcomes.push(outcome);
    console.log(
      `${outcome.ok ? 'ok  ' : 'FAIL'} ${String(outcome.seconds).padStart(5)} s  ${ask}  [${outcome.tools.join(', ')}]${outcome.ok ? '' : `\n     ${outcome.faults.join('; ')}`}`,
    );
    if (values.show || !outcome.ok) console.log(`     ${outcome.text.replace(/\n+/g, ' / ').slice(0, 500)}`);
  }
};
await Promise.all(Array.from({ length: Number(values.together) }, worker));
const passed = outcomes.filter((one) => one.ok).length;
console.log(`\n${passed} of ${outcomes.length} passed with ${values.model}`);
if (values.out) {
  mkdirSync(dirname(values.out), { recursive: true });
  writeFileSync(values.out, JSON.stringify(outcomes, null, 2));
}
process.exit(0);
