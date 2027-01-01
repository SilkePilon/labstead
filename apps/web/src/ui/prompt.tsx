import * as Popover from '@radix-ui/react-popover';
import { useSettings } from '../live/hooks';
import { Copy } from './copy';
import { Icon } from './icon';

export const usePromptWords = () =>
  useSettings().assistant.on
    ? {
        open: 'Prompt for an AI agent',
        short: 'AI prompt',
        copy: 'Copy prompt',
        warn: 'Read the prompt before use',
        why: 'An agent can change the server with it',
        icon: 'ai' as const,
      }
    : {
        open: 'Written instructions',
        short: 'Instructions',
        copy: 'Copy instructions',
        warn: 'Read the instructions before use',
        why: 'They change the server',
        icon: 'note' as const,
      };

export function PromptView({ text, back }: { text: string; back?: () => void }) {
  const words = usePromptWords();
  return (
    <div className="prompt-view">
      <p className="prompt-warn" role="note">
        <Icon name="alert" size={17} />
        <span>
          <b>{words.warn}</b>
          <span>{words.why}</span>
        </span>
      </p>
      <pre>{text}</pre>
      <footer>
        {back && (
          <button type="button" className="act" onClick={back}>
            Back
          </button>
        )}
        <Copy label={words.copy} text={text} main />
      </footer>
    </div>
  );
}

export function PromptButton({ text, main }: { text: string; main?: boolean }) {
  const words = usePromptWords();
  return (
    <Popover.Root>
      <Popover.Trigger className={`act${main ? ' main' : ''}`}>{words.copy}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="menu guide prompt-pop"
          side="top"
          align="end"
          sideOffset={10}
          collisionPadding={14}
          aria-label={words.open}
        >
          <PromptView text={text} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
