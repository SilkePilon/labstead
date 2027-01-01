import type { Permission, Rule } from '@labstead/sdk';
import * as Popover from '@radix-ui/react-popover';
import { motion } from 'motion/react';
import { type KeyboardEvent, useRef, useState } from 'react';
import { Icon, type IconName } from '../ui/icon';
import { Light, useGlow } from '../ui/light';
import { GREEN, LitIcon } from '../ui/lit';
import { AMBER } from '../ui/shining';
import { type Ability, abilities, isLocked, marksFor } from './abilities';
import { type Seat, type Seen, withRule } from './seat';

const words: Record<Rule, { name: string; icon: IconName; tone?: string }> = {
  allow: { name: 'Allowed', icon: 'check', tone: GREEN },
  ask: { name: 'Requires approval', icon: 'shield', tone: AMBER },
  block: { name: 'Blocked', icon: 'lock' },
};
const fromFloor = (_: number, v: number) => 0.55 * v ** 4;
const floor = { u: 0.5, v: 1 };
const canDrag = matchMedia('(pointer: fine)').matches;
const glide = { type: 'spring', visualDuration: 0.3, bounce: 0 } as const;
type Change = (next: Partial<Seat>) => void;
type Find = (x: number, y: number) => Rule | null;

const focusPiece = (id: string) =>
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-piece='${id}']`)?.focus());
const walk = (event: KeyboardEvent<HTMLElement>) => {
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
  if (!step) return;
  event.preventDefault();
  const all = [...event.currentTarget.querySelectorAll('button')];
  const at = all.indexOf(document.activeElement as HTMLButtonElement);
  all[(at + step + all.length) % all.length]!.focus();
};

function Choices({
  ability,
  state,
  seen,
  onPick,
}: {
  ability: Ability;
  state: Rule;
  seen: Seen;
  onPick: (rule: Rule) => void;
}) {
  return (
    <div role="radiogroup" aria-label={ability.name} onKeyDown={walk}>
      {marksFor[seen.kind].map((rule) => (
        <button
          key={rule}
          type="button"
          role="radio"
          aria-checked={rule === state}
          className="menu-item"
          onClick={() => onPick(rule)}
        >
          <Icon name={words[rule].icon} size={16} className={`acc-${rule}`} /> {words[rule].name}
          <span className="state">{rule === state && <Icon name="check" size={15} />}</span>
        </button>
      ))}
    </div>
  );
}

interface Shared {
  seen: Seen;
  state: Rule;
  find: Find;
  onOver: (over: Rule | null) => void;
  onChange: Change;
}
function Piece({ ability, seen, state, onOver, find, onChange }: Shared & { ability: Ability }) {
  const [open, setOpen] = useState(false);
  const moved = useRef(false);
  const byKey = useRef(false);
  const shut = isLocked(seen.kind, ability.id);
  const fixed = shut || Boolean(seen.fixed);
  const move = (rule: Rule | null) => {
    const next = rule && rule !== state ? withRule(seen, ability.id as Permission, rule) : null;
    if (next) onChange(next);
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Anchor asChild>
        <motion.button
          layout="position"
          layoutId={`${seen.id}-${ability.id}`}
          transition={glide}
          type="button"
          className="acc-piece"
          data-piece={ability.id}
          data-mark={state}
          data-fixed={fixed || undefined}
          aria-label={`${ability.name}, ${words[state].name}`}
          aria-expanded={open}
          drag={!fixed && canDrag}
          dragSnapToOrigin
          dragMomentum={false}
          dragElastic={1}
          whileDrag={{ scale: 1.05, zIndex: 6 }}
          onDragStart={() => {
            moved.current = true;
            setOpen(false);
          }}
          onDrag={(_, info) => {
            const to = find(info.point.x, info.point.y);
            onOver(to === state ? null : to);
          }}
          onDragEnd={(_, info) => {
            onOver(null);
            move(find(info.point.x, info.point.y));
            setTimeout(() => (moved.current = false), 60);
          }}
          onClick={(event) => {
            byKey.current = event.detail === 0;
            if (!moved.current) setOpen(!open);
          }}
        >
          <LitIcon icon={ability.icon} on={state !== 'block'} tone={state === 'ask' ? AMBER : GREEN} />
          {ability.name}
          {shut && <Icon name="lock" size={13} className="acc-shut" />}
        </motion.button>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          className="menu acc-menu"
          side="bottom"
          align="start"
          sideOffset={8}
          collisionPadding={14}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            if (byKey.current)
              (event.currentTarget as HTMLElement).querySelector<HTMLElement>('[aria-checked=true]')?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (byKey.current) focusPiece(ability.id);
          }}
        >
          <p>{ability.what}</p>
          {fixed ? (
            <p className="quiet">
              {shut ? `Always blocked for ${seen.kind === 'agent' ? 'agents' : 'the assistant'}` : seen.fixed}
            </p>
          ) : (
            <Choices
              ability={ability}
              state={state}
              seen={seen}
              onPick={(rule) => {
                setOpen(false);
                move(rule);
                if (byKey.current) focusPiece(ability.id);
              }}
            />
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Group({ list, over, tail, ...shared }: Shared & { list: Ability[]; over: boolean; tail: boolean }) {
  const { seen, state, onChange } = shared;
  const { name, icon, tone } = words[state];
  const look = useGlow(fromFloor, tone ?? '#8b9199');
  return (
    <section className="acc-group" data-group={state} aria-label={name}>
      <motion.span layout transition={glide} className="acc-back" style={{ borderRadius: 15 }} aria-hidden />
      <Light on={over} look={look} from={floor} />
      <motion.h4 layout="position" transition={glide}>
        <Icon name={icon} size={15} className={`acc-${state}`} /> {name}
        <span className="tab">{list.length}</span>
        {tail && seen.changed > 0 && !seen.fixed && (
          <button type="button" className="up-source" onClick={() => onChange({ marks: {} })}>
            Reset {seen.changed} {seen.changed === 1 ? 'exception' : 'exceptions'}
          </button>
        )}
      </motion.h4>
      <div className="acc-pieces">
        {list.map((ability) => (
          <Piece key={ability.id} ability={ability} {...shared} />
        ))}
        {!list.length && <span className="acc-none">None</span>}
      </div>
    </section>
  );
}

export function Board({ seen, off, onChange }: { seen: Seen; off?: boolean; onChange: Change }) {
  const box = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState<Rule | null>(null);
  const owner = seen.level === 'owner';
  const find: Find = (x, y) => {
    const spot = { x: x - scrollX, y: y - scrollY };
    for (const node of box.current?.querySelectorAll<HTMLElement>('[data-group]') ?? []) {
      const { left, right, top, bottom } = node.getBoundingClientRect();
      if (spot.x >= left && spot.x <= right && spot.y >= top && spot.y <= bottom) return node.dataset.group as Rule;
    }
    return null;
  };
  return (
    <div ref={box} className="acc-board" data-off={off || undefined}>
      {marksFor[seen.kind]
        .filter((rule) => !owner || rule === 'allow')
        .map((rule, i) => (
          <Group
            key={rule}
            state={rule}
            list={abilities.filter((ability) => seen.ruleOf(ability.id) === rule)}
            seen={seen}
            over={over === rule}
            onOver={setOver}
            find={find}
            onChange={onChange}
            tail={i === 0}
          />
        ))}
    </div>
  );
}
