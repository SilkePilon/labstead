import type { Draft, MadeWidget } from '@labstead/protocol';
import type { Recipe } from '@labstead/sdk';
import { checkRecipe, LONG_TITLE, SHORT_TITLE, sourceOf, waysOf } from '@labstead/sdk/recipe';
import { useEffect, useMemo, useRef, useState } from 'react';
import { natural } from '../board/Thumb';
import { Button } from '../components/arc/button/button';
import { TextShimmer } from '../components/arc/text-shimmer/text-shimmer';
import { Dither } from '../dither/charts';
import { hex, type Paint, ramp } from '../dither/engine';
import { glow } from '../dither/trouble';
import { useFormat } from '../format';
import { faultOf, run } from '../live/call';
import { useList, useMay, useSettings } from '../live/hooks';
import { useKinds } from '../live/kinds';
import { entryOf, put, take } from '../live/topics';
import { Frame } from '../open/Sheet';
import { type Size, spanOf } from '../state/boards';
import { useTint } from '../state/look';
import { changeBoard, currentWidgets, usePage } from '../state/pages';
import { closeView, pushView, ui, type View } from '../state/ui';
import { Icon, isIcon } from '../ui/icon';
import { Field, Tabs } from '../ui/tabs';
import { AiTag, Drawn } from '../widgets/made/face';
import { hasKind } from '../widgets/offer';
import { recipeSizes, widgetOf } from '../widgets/registry';
import { useModels } from './Menus';
import { offers } from './talks';

type Said = MadeWidget['talk'][number];
type KindOf = Parameters<typeof checkRecipe>[1]['kindOf'];
const sizeNames = { small: 'Small', medium: 'Medium', large: 'Large' } as const;
const ideas: [text: string, kind: string][] = [
  ['Apps without a restart this month', 'app'],
  ['Days until each volume is full', 'volume'],
  ['Energy cost per machine', 'machine'],
  ['Oldest pending update', 'update'],
  ['Certificates that expire first', 'certificate'],
  ['Free memory per machine', 'machine'],
  ['Failed jobs', 'job'],
  ['Slowest app', 'check'],
];
const MOST_IDEAS = 6;
const filler = /^(what|which|how|when|who|the|a|an|of|in|on|for|per|each|every|this|that|is|are|do|does|much|many)$/i;
const shorten = (title: string) => {
  if (title.length <= SHORT_TITLE) return title;
  const words = title.split(' ').filter((word) => !filler.test(word));
  while (words.length > 1 && words.join(' ').length > SHORT_TITLE) words.pop();
  return (words.join(' ') || title)
    .slice(0, SHORT_TITLE)
    .trim()
    .replace(/^./, (first) => first.toUpperCase());
};
const fresh = (id: string) => `made-${id}-${crypto.getRandomValues(new Uint32Array(1))[0]!.toString(36)}`;
const isPlaced = (made: string) => currentWidgets().some((one) => one.kind === 'made' && one.source === made);

const nudgesFor = (recipe: Recipe, kindOf: KindOf): string[] => {
  const source = sourceOf(recipe.reads, kindOf, recipe.period);
  const list = recipe.shows.includes('list');
  const past = typeof source !== 'string' && source.from.history && waysOf(source.from).length > 0;
  return [
    list ? 'Number only' : 'Show as list',
    past && !recipe.shows.includes('graph') ? 'Show as graph' : null,
    recipe.sort === 'lowest' ? 'Highest first' : 'Lowest first',
  ].filter((text): text is string => text !== null);
};

export default function Maker({ id, tab: first }: View) {
  const format = useFormat();
  const on = useSettings().assistant.on;
  const may = useMay('pages');
  const old = useList('made').find((one) => one.id === id);
  const { current } = useModels();
  const { board } = usePage();
  const { ready, kindOf } = useKinds();
  const [talk, setTalk] = useState<Said[]>(old?.talk ?? []);
  const [recipe, setRecipe] = useState<Recipe | null>(old?.recipe ?? null);
  const [answer, setAnswer] = useState<Draft | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [fault, setFault] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [text, setText] = useState('');
  const [turn, setTurn] = useState(0);
  const end = useRef<HTMLDivElement>(null);
  const gone = useRef(false);
  const kinds = kindOf as unknown as KindOf;
  const checks = useMemo(() => (recipe && ready ? checkRecipe(recipe, { kindOf: kinds }).checks : []), [recipe, ready]);
  const wrong = recipe?.reads.includes(':') ? [] : checks.flatMap((check) => check.faults);
  const busy = asking !== null;
  const by = old?.by ?? current?.provider ?? 'AI';

  const send = async (question: string) => {
    const ask = question.trim().slice(0, 600);
    if (!ask || busy) return;
    setText('');
    setFault(undefined);
    setAnswer(null);
    setAsking(ask);
    try {
      const draft = await run('assistant.draft', { ask, widgets: offers(), ...(recipe ? { before: recipe } : {}) });
      if (gone.current) return;
      setTalk((all) => [...all, { ask, steps: draft.steps, text: draft.text }]);
      setAnswer(draft);
      if (draft.recipe) {
        setRecipe(draft.recipe);
        setTurn((count) => count + 1);
      }
    } catch (error) {
      if (!gone.current) {
        setTalk((all) => [...all, { ask, steps: [], text: faultOf(error) }]);
      }
    } finally {
      if (!gone.current) setAsking(null);
    }
  };
  useEffect(() => {
    gone.current = false;
    if (first && !old) void send(first);
    return () => void (gone.current = true);
  }, []);
  useEffect(() => void end.current?.scrollIntoView({ block: 'end' }), [talk.length, asking]);

  const long = useRef('');
  const resize = (size: Recipe['size']) => {
    if (!recipe) return;
    const list = size === 'large' || recipe.shows.includes('list');
    if (size === 'small' && recipe.size !== 'small') long.current = recipe.title;
    const title =
      size === 'small' ? shorten(recipe.title) : shorten(long.current) === recipe.title ? long.current : recipe.title;
    const { total, ...rest } = recipe;
    setRecipe({
      ...(size === 'large' ? rest : recipe),
      title: title.slice(0, LONG_TITLE),
      size,
      shows: size === 'small' && list ? ['number', 'line', 'bars'] : size === 'large' ? ['list'] : recipe.shows,
    });
  };
  const place = (kind: string, source: string | undefined, size: Size) => {
    const widget = { id: fresh(source ?? kind), kind, size, ...(source ? { source } : {}) };
    changeBoard((list) => [...list, widget]);
    closeView();
    ui.set({ fresh: widget.id });
  };
  const keep = async () => {
    if (!recipe || saving) return;
    setSaving(true);
    try {
      const made = await run('assistant.keep', { ...(old ? { id: old.id } : {}), recipe, talk });
      put('made', made);
      const size = recipeSizes[recipe.size]!;
      if (!isPlaced(made.id)) return place('made', made.id, size);
      changeBoard((list) =>
        list.map((one) => (one.kind === 'made' && one.source === made.id ? { ...one, size } : one)),
      );
      closeView();
    } catch (error) {
      setFault(faultOf(error));
    } finally {
      setSaving(false);
    }
  };
  const drop = async () => {
    if (!old) return;
    try {
      await run('assistant.drop', { id: old.id });
      if (isPlaced(old.id))
        changeBoard((list) => list.filter((one) => !(one.kind === 'made' && one.source === old.id)));
      if (entryOf('made', old.id)) take('made', old.id);
      closeView();
    } catch (error) {
      setFault(faultOf(error));
    }
  };
  const placed = old && isPlaced(old.id);
  const changed = old && JSON.stringify(recipe) !== JSON.stringify(old.recipe);
  const offered = answer?.ready && widgetOf(answer.ready.kind, answer.ready.source);
  const title = recipe?.title || (on ? 'New AI widget' : 'Widget');

  const look = (
    <Look recipe={recipe} busy={busy} turn={turn} by={on ? by : undefined} onSize={may ? resize : undefined} />
  );
  return (
    <Frame
      className={on ? 'maker' : 'maker plain'}
      lead={on ? old ? <AiTag size={34} /> : <Icon name="ai" size={18} /> : <Icon name="chart" size={18} />}
      title={title}
      note={
        on
          ? old
            ? `Generated by ${old.by}, ${format.longDate(old.time)}`
            : `${by} builds it from standard components`
          : undefined
      }
      foot={
        may && (
          <>
            <Button
              disabled={!recipe || busy || saving || wrong.length > 0 || Boolean(placed && !changed)}
              onClick={() => void keep()}
            >
              {placed ? (changed ? 'Save changes' : 'No changes') : `Add to ${board?.name ?? 'page'}`}
            </Button>
            {old && (
              <Button variant="ghost" onClick={() => void drop()}>
                <Icon name="trash" /> Delete
              </Button>
            )}
            <span className="grow" />
            <span className={fault || wrong.length ? 'quiet bad' : 'quiet'} role={fault ? 'alert' : undefined}>
              {fault ?? wrong[0] ?? (on ? 'Labeled as AI-generated' : '')}
            </span>
          </>
        )
      }
    >
      {on && (
        <div className="maker-talk">
          <div className="maker-lines">
            {!talk.length && !busy && (
              <div className="maker-start">
                <p>Describe the widget</p>
                <ul>
                  {ideas
                    .filter(([, kind]) => hasKind(kind))
                    .slice(0, MOST_IDEAS)
                    .map(([idea]) => (
                      <li key={idea}>
                        <button type="button" onClick={() => void send(idea)}>
                          {idea}
                          <Icon name="forward" size={15} />
                        </button>
                      </li>
                    ))}
                </ul>
              </div>
            )}
            {talk.map((said, i) => (
              <Line key={i} said={said} />
            ))}
            {asking && (
              <>
                <p className="said">{asking}</p>
                <div className="reply">
                  <ul className="steps">
                    <li>
                      <Icon name="box" size={14} />
                      <TextShimmer>{recipe ? 'Updating the widget…' : 'Reading data sources…'}</TextShimmer>
                    </li>
                  </ul>
                </div>
              </>
            )}
            {!busy && offered && answer?.ready && may && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => place(answer.ready!.kind, answer.ready!.source, offered.shelf ?? offered.sizes[0]!)}
              >
                Add {answer.ready.name}
              </Button>
            )}
            {!busy && answer?.plugin && (
              <Button size="sm" variant="secondary" onClick={() => pushView({ name: 'plugin', id: answer.plugin!.id })}>
                Open {answer.plugin.name}
              </Button>
            )}
            <div ref={end} />
          </div>
          <div className="maker-say">
            {recipe && !busy && ready && (
              <ul className="maker-nudges">
                {nudgesFor(recipe, kinds).map((nudge) => (
                  <li key={nudge}>
                    <button type="button" className="act" onClick={() => void send(nudge)}>
                      {nudge}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <Field
              focus
              label={recipe ? 'Request a change' : 'Describe the widget'}
              value={text}
              onValueChange={setText}
              onEnter={() => void send(text)}
            >
              <button
                type="button"
                className={`field-go${text.trim() ? ' ready' : ''}`}
                aria-label="Send"
                disabled={!text.trim() || busy}
                onClick={() => void send(text)}
              >
                <Icon name="send" size={16} weight={2} />
              </button>
            </Field>
          </div>
        </div>
      )}
      <div className="maker-side">{look}</div>
    </Frame>
  );
}

const Line = ({ said }: { said: Said }) => (
  <>
    <p className="said">{said.ask}</p>
    <div className="reply">
      {said.steps.length > 0 && (
        <ul className="steps">
          {said.steps.map((step) => (
            <li key={step.text}>
              <Icon name={isIcon(step.icon) ? step.icon : 'check'} size={14} />
              {step.text}
            </li>
          ))}
        </ul>
      )}
      <p className="answer">{said.text}</p>
    </div>
  </>
);

function Look({
  recipe,
  busy,
  turn,
  by,
  onSize,
}: {
  recipe: Recipe | null;
  busy: boolean;
  turn: number;
  by?: string;
  onSize?: (size: Recipe['size']) => void;
}) {
  const tint = useTint();
  const paint = useMemo<Paint>(() => {
    const tones = ramp(hex(tint));
    return (frame, tick) => {
      const breath = busy ? 0.1 + 0.08 * Math.sin(tick * 0.5) : 0;
      glow(
        frame,
        tones,
        0.82,
        (u, v) => (0.86 + breath) * Math.max(0, 1 - Math.hypot((u - 0.5) / 0.62, (v - 0.5) / 0.6)),
      );
    };
  }, [tint, busy]);
  const size = recipe ? recipeSizes[recipe.size]! : '1x1';
  const box = natural(size);
  const [wide] = spanOf(size);
  return (
    <>
      <div className="maker-stage">
        <Dither paint={paint} live={busy} className="fill" />
        {recipe ? (
          <div key={turn} className="tile still" data-wide={wide} style={box}>
            <div className="skin" />
            <div className="inside">
              <Drawn
                id="preview"
                recipe={recipe}
                size={size}
                mark={by ? <AiTag /> : <Icon name="chart" size={14} weight={1.9} />}
              />
            </div>
          </div>
        ) : (
          <div className="maker-empty" style={box}>
            {busy ? 'Generating…' : 'Preview'}
          </div>
        )}
      </div>
      {recipe && onSize && (
        <div className="maker-sizes">
          <Tabs
            size="sm"
            label="Size"
            options={Object.entries(sizeNames).map(([value, label]) => ({ value, label }))}
            value={recipe.size}
            onValueChange={(value) => onSize(value as Recipe['size'])}
          />
        </div>
      )}
    </>
  );
}
