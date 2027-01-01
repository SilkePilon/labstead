import type { OtherUpdater, UpdateRules } from '@labstead/protocol';
import { useEffect, useState } from 'react';
import { Bars } from '../dither/charts';
import { useFormat } from '../format';
import { useWork } from '../live/action';
import { run } from '../live/call';
import { saveSettings, useCall, useItems, useMay, useSettings } from '../live/hooks';
import { ActFace } from '../ui/act';
import { Switch } from '../ui/light';
import { AppMark } from '../ui/logo';
import { useAsk } from './ask';
import { RED } from './Marks';
import type { Plan } from './plan';
import { Choose, Rule } from './Rule';

const GREY = '#8b9096';
const NIGHT = { from: '03:00', to: '05:00' };
type Window = NonNullable<UpdateRules['window']>;
const windowText = ({ from, to }: Window) => `${from} to ${to}`;

export function RulesTab({ plan }: { plan: Plan }) {
  const rules = plan.rules;
  return rules ? <Rules rules={rules} plan={plan} /> : <p className="none">Loading…</p>;
}
function Rules({ rules: saved, plan }: { rules: UpdateRules; plan: Plan }) {
  const format = useFormat();
  const may = useMay('updates');
  const { ask, fault } = useAsk();
  const [draft, setDraft] = useState<UpdateRules | null>(null);
  useEffect(() => setDraft(null), [saved]);
  const rules = draft ?? saved;
  const put = (next: Partial<UpdateRules>) => {
    setDraft({ ...rules, ...next });
    void ask('rules', () => run('updates.rules', next)).then((good) => good || setDraft(null));
  };
  const { data: preview } = useCall('updates.preview', rules, { fresh: 60_000 });
  const [own, setOwn] = useState<Window | null>(null);
  useEffect(() => {
    if (saved.window && windowText(saved.window) !== windowText(NIGHT)) setOwn(saved.window);
  }, [saved]);
  const windows = [NIGHT, ...(own ? [own] : [])];
  const next = plan.self.find(({ planned }) => planned === 'rule')?.plannedAt;
  const gitops = useItems('app').items.some((app) => app.gitops);
  const failed = preview?.days.reduce((sum, day) => sum + day.failed, 0) ?? 0;
  return (
    <div className="up-rules">
      <ul className="plug-rights">
        <Choose
          name="Minor and patch releases"
          off={!may}
          value={rules.small}
          options={[
            ['auto', 'Automatic'],
            ['manual', 'Manual'],
          ]}
          onPick={(small) => put({ small })}
        />
        <Choose
          name="Major releases"
          off={!may}
          value={rules.major}
          options={[
            ['auto', 'Automatic'],
            ['manual', 'Manual'],
          ]}
          onPick={(major) => put({ major })}
        />
        <Rule name="Prioritize security fixes" note="Ignores the minimum release age">
          <Switch
            checked={rules.security}
            disabled={!may}
            onCheckedChange={(security) => put({ security })}
            aria-label="Prioritize security fixes"
          />
        </Rule>
        <Choose
          name="Minimum release age"
          wheel="up"
          off={!may}
          value={String(rules.age)}
          options={[
            ['0', 'None'],
            ['1', '1 day'],
            ['3', '3 days'],
            ['7', '7 days'],
          ]}
          onPick={(age) => put({ age: Number(age) as UpdateRules['age'] })}
        />
        <Choose
          name="Install window"
          note={
            next
              ? `Next run ${format.daysFrom(next) === 0 ? 'at' : `${format.day(next).toLowerCase()} at`} ${format.clock(next)}`
              : 'Nothing scheduled'
          }
          off={!may}
          value={rules.window ? windowText(rules.window) : 'any'}
          options={[['any', 'Any time'], ...windows.map((one): [string, string] => [windowText(one), windowText(one)])]}
          onPick={(text) => put({ window: windows.find((one) => windowText(one) === text) ?? null })}
        />
        <Choose
          name="Parallel installs"
          wheel="up"
          off={!may}
          value={String(rules.parallel)}
          options={[
            ['1', '1'],
            ['3', '3'],
            ['0', 'Unlimited'],
          ]}
          onPick={(parallel) => put({ parallel: Number(parallel) as UpdateRules['parallel'] })}
        />
        <Rule name="Group related apps" note="Apps from the same repository with the same version">
          <Switch
            checked={rules.group}
            disabled={!may}
            onCheckedChange={(group) => put({ group })}
            aria-label="Group related apps"
          />
        </Rule>
        <Choose
          name="On failure"
          note="Health, response and errors are verified for 30 minutes"
          off={!may}
          value={rules.failure}
          options={[
            ['undo', 'Roll back'],
            ['tell', 'Notify'],
          ]}
          onPick={(failure) => put({ failure })}
        />
        {gitops && <Commits ask={ask} />}
      </ul>
      <div className="up-side">
        <section className="up-try">
          <h4>Preview for the last 30 days</h4>
          <Bars
            className="up-bars"
            top={Math.max(5, ...(preview?.days ?? []).map((day) => day.automatic + day.manual + day.failed)) + 1}
            stacks={(preview?.days ?? Array.from({ length: 30 }, () => ({ automatic: 0, manual: 0, failed: 0 }))).map(
              (day, i) => ({
                key: String(i),
                parts: [
                  { value: day.failed, tone: rules.failure === 'undo' ? 'tint' : RED },
                  { value: Math.max(0, day.automatic - day.failed), tone: 'tint' },
                  { value: day.manual, tone: GREY },
                ],
              }),
            )}
          />
          <dl className="up-sum">
            <div>
              <dt>Automatic</dt>
              <dd className="tab">{preview?.automatic ?? '–'}</dd>
            </div>
            <div>
              <dt>Manual</dt>
              <dd className="tab">{preview?.manual ?? '–'}</dd>
            </div>
            {(preview?.prevented ?? 0) > 0 && (
              <div>
                <dt>{preview!.prevented === 1 ? 'Failure prevented' : 'Failures prevented'}</dt>
                <dd className="tab">{preview!.prevented}</dd>
              </div>
            )}
            {failed > 0 && (
              <div>
                <dt>{rules.failure === 'undo' ? 'Rolled back' : 'Failed'}</dt>
                <dd className={`tab${rules.failure === 'undo' ? '' : ' stop'}`}>{failed}</dd>
              </div>
            )}
          </dl>
        </section>
        <Services />
        {fault && (
          <p className="up-hint stop" role="alert">
            {fault}
          </p>
        )}
        <p className="up-hint">Rules are stored in homelab.yaml</p>
      </div>
    </div>
  );
}

function Commits({ ask }: { ask: ReturnType<typeof useAsk>['ask'] }) {
  const { save } = useSettings();
  const may = useMay('access');
  return (
    <Choose
      name="Commit method"
      off={!may}
      value={save === 'pull' ? 'pull' : 'commit'}
      options={[
        ['commit', 'Push to main'],
        ['pull', 'Pull request'],
      ]}
      onPick={(next) => void ask('save', () => saveSettings({ save: next }))}
    />
  );
}

function Services() {
  const { data = [], again } = useCall('updates.others', {});
  const shown = data.filter(({ active, takenAt }) => active || takenAt);
  return shown.map((service) => <Service key={service.id} service={service} changed={again} />);
}
function Service({ service, changed }: { service: OtherUpdater; changed: () => Promise<void> }) {
  const format = useFormat();
  const may = useMay('updates');
  const { id, name, logo, active, takenAt, facts } = service;
  const work = useWork(`service ${id} ${active}`, () =>
    active ? run('updates.take', { from: id }) : run('updates.back', { to: id }),
  );
  useEffect(() => {
    if (work.phase === 'done') void changed();
  }, [work.phase, changed]);
  const busy = work.phase === 'busy' || work.phase === 'asking';
  return (
    <section className="up-bot">
      <AppMark name={logo} label={name} size={38} />
      <span className="text">
        <b className="cut">{name}</b>
        <span className={`cut${work.phase === 'failed' ? ' stop' : ''}`}>
          {busy
            ? (work.text ?? 'Starting…')
            : work.phase === 'failed'
              ? work.fault
              : active
                ? `Active${facts[0] ? `, ${facts[0].text}` : ''}`
                : `Disabled ${format.daysFrom(takenAt!) > -2 ? format.day(takenAt!).toLowerCase() : `on ${format.longDate(takenAt!)}`}`}
        </span>
      </span>
      {may && <ActFace work={work} label={active ? 'Switch' : 'Switch back'} sure />}
    </section>
  );
}
