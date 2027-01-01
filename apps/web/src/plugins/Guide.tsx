import type { Guide as Steps } from '@labstead/sdk';
import * as Popover from '@radix-ui/react-popover';
import { type ReactNode, useRef, useState } from 'react';
import { CopyButton } from '../components/arc/copy-button/copy-button';
import { useItem, useItems } from '../live/hooks';
import { PRODUCT } from '../name';
import { Icon } from '../ui/icon';
import { PromptView, usePromptWords } from '../ui/prompt';
import { agentPrompt } from './agent-prompt';
import { PluginMark } from './Card';
import { type Target, useOwnAddress } from './target';
import { labelOf } from './use-connect';

export const marked = (text: string): ReactNode[] =>
  text
    .split(/(\*[^*]+\*|`[^`]+`)/)
    .map((part, i) =>
      part.startsWith('*') && part.length > 2 ? (
        <b key={i}>{part.slice(1, -1)}</b>
      ) : part.startsWith('`') && part.length > 2 ? (
        <code key={i}>{part.slice(1, -1)}</code>
      ) : (
        part
      ),
    );

export const Line = ({ text, label }: { text: string; label?: string }) => (
  <div className="line">
    <pre>{text}</pre>
    <CopyButton value={text} label={label ?? 'Copy'} iconOnly />
  </div>
);

const Out = ({ label, href, main }: { label: string; href: string; main?: boolean }) => (
  <a className={`act guide-out${main ? ' main' : ''}`} href={href} target="_blank" rel="noreferrer">
    <span className="cut">{label}</span>
    <Icon name="out" size={14} />
  </a>
);
const join = (base: string, path: string) => {
  const url = new URL(base);
  const [before, hash] = path.split('#') as [string, string | undefined];
  const root = `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
  return `${root}${before.startsWith('/') ? before : `/${before}`}${hash === undefined ? '' : `#${hash}`}`;
};
const isWeb = (link: string | undefined): link is string => /^https?:\/\//i.test(link ?? '');

interface Body {
  guide: Steps;
  target: Target;
  address?: string;
  children?: ReactNode;
}
export function GuideBody({ guide, target, address, children }: Body) {
  const own = useOwnAddress(target);
  const typed = address && !own ? (isWeb(address) ? address : `http://${address}`) : own;
  const { open } = guide;
  const link = open?.url ?? (open && typed && URL.canParse(typed) ? join(typed, open.path ?? '/') : undefined);
  return (
    <>
      <ol>
        {guide.steps.map((step, i) => (
          <li key={step}>
            <span className="tab" aria-hidden>
              {i + 1}
            </span>
            <p>{marked(step)}</p>
          </li>
        ))}
      </ol>
      {guide.commands?.map(({ label, text, what }) => (
        <div key={label} className="guide-command">
          <b>{label}</b>
          {what && <p>{what}</p>}
          <Line text={text} label={`Copy ${label.toLowerCase()}`} />
        </div>
      ))}
      <p className="guide-access" data-wide={guide.wide || undefined}>
        <Icon name={guide.wide ? 'alert' : 'shield'} size={16} />
        <span>
          <b>{guide.access}</b>
          {guide.why && <span>{guide.why}</span>}
        </span>
      </p>
      <footer>
        {open && isWeb(link) && <Out label={open.label} href={link} main />}
        {isWeb(guide.docs) && <Out label="Documentation" href={guide.docs} />}
        {children}
      </footer>
    </>
  );
}

function usePrompt(target: Target, guide: Steps | undefined, address?: string): string {
  const { plugin, name, found, connection } = target;
  const own = useOwnAddress(target);
  const app = useItem('app', found?.app ?? connection?.app).item;
  const platform = useItem('platform', app?.platform).item;
  const machines = useItems('machine').items.filter(({ id }) => app?.machines?.includes(id));
  if (!guide) return '';
  const fields = Object.entries(plugin.connect?.fields ?? {}).map(([id, field]) => labelOf(id, field));
  return agentPrompt(guide, {
    name: name || plugin.name,
    product: PRODUCT,
    fields,
    address: own ?? (address || undefined),
    app,
    platform,
    machines: machines.map((one) => one.name),
  });
}

export function KeyHelp({ target, address, beside }: { target: Target; address?: string; beside?: boolean }) {
  const right = beside && innerWidth > 900;
  const trigger = useRef<HTMLButtonElement>(null);
  const { plugin } = target;
  const guide = plugin.connect?.guide;
  const words = usePromptWords();
  const prompt = usePrompt(target, guide, address);
  const [asks, setAsks] = useState(false);
  if (!guide) return null;
  return (
    <Popover.Root onOpenChange={(open) => open && setAsks(false)}>
      <Popover.Trigger ref={trigger} className="key-help">
        <Icon name="help" size={15} weight={1.8} />
        {guide.get}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="menu guide"
          side={right ? 'right' : 'bottom'}
          align="start"
          sideOffset={right ? 20 : 8}
          alignOffset={right ? -14 : 0}
          collisionPadding={14}
          aria-label={`${plugin.name}, ${guide.get}`}
          onInteractOutside={(event) => {
            if (trigger.current?.closest('.key, .set-card, .mind, .choose')?.contains(event.target as Node))
              event.preventDefault();
          }}
        >
          <header>
            <PluginMark plugin={plugin} size={36} />
            <span className="text">
              <b className="cut">{plugin.name}</b>
              <span className="cut">{asks ? words.open : guide.get}</span>
            </span>
          </header>
          {asks ? (
            <PromptView text={prompt} back={() => setAsks(false)} />
          ) : (
            <GuideBody guide={guide} target={target} address={address}>
              <button type="button" className="act guide-ask" aria-label={words.open} onClick={() => setAsks(true)}>
                <Icon name={words.icon} size={15} weight={1.8} /> {words.short}
              </button>
            </GuideBody>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
