import { limits } from '@labstead/protocol';
import { useFormat } from '../format';
import { useDoc, useIssues, useSettings } from '../live/hooks';
import { IssueMark } from '../open/issue';
import { Switch } from '../ui/light';
import { Choose, Rule } from '../ui/rule';
import { Channels } from './Channels';
import { limitRows, OFF, optionsFor } from './limits';
import { Quiet } from './Quiet';
import { save } from './save';

const MOST = 3;
function Open() {
  const { issues } = useIssues();
  return (
    <section className="watch-now">
      <h4>
        Needs attention <span className="tab">{issues.length}</span>
      </h4>
      <ul>
        {issues.slice(0, MOST).map((issue) => (
          <li key={issue.id}>
            <IssueMark issue={issue} />
            <span className="text">
              <b className="cut">{issue.title}</b>
              {issue.why && <span className="cut">{issue.why}</span>}
            </span>
          </li>
        ))}
      </ul>
      {!issues.length && <p className="none">No open issues</p>}
    </section>
  );
}

export function Alerts() {
  const settings = useSettings();
  const format = useFormat();
  const kinds = useDoc('kinds');
  const has = (wanted: string[]) => !kinds || kinds.some(({ id, state }) => wanted.includes(id) && state !== 'none');
  return (
    <div className="up-rules watch">
      <ul className="plug-rights">
        {limitRows
          .filter((row) => has(row.kinds))
          .map((row) => {
            const own = settings.limits[row.id];
            const now = own === undefined ? limits[row.id] : own;
            return (
              <Choose
                key={row.id}
                name={row.name}
                wheel="up"
                value={now === null ? OFF : String(now)}
                options={optionsFor(row, now, format)}
                onPick={(next) =>
                  save({ limits: { ...settings.limits, [row.id]: next === OFF ? null : Number(next) } })
                }
              />
            );
          })}
        <Rule name="Failed jobs">
          <Switch
            checked={settings.alerts.jobs}
            onCheckedChange={(jobs) => save({ alerts: { jobs } })}
            aria-label="Failed jobs"
          />
        </Rule>
        <Rule name="Updates to review">
          <Switch
            checked={settings.alerts.updates}
            onCheckedChange={(updates) => save({ alerts: { updates } })}
            aria-label="Updates to review"
          />
        </Rule>
      </ul>
      <div className="watch-side">
        <Open />
        <Channels />
        <Quiet />
      </div>
    </div>
  );
}
