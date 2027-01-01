import type { PluginEntry } from '@labstead/protocol';
import { Mini, natural } from '../board/Thumb';
import { faultOf } from '../live/call';
import { listOf } from '../live/topics';
import type { Placed, Size } from '../state/boards';
import { changeBoard, currentBoard } from '../state/pages';
import { closeView, ui } from '../state/ui';
import { Icon, type IconName } from '../ui/icon';
import type { Widget } from '../widgets/kit';
import { isOffered } from '../widgets/offer';
import { widgetOf, widgets } from '../widgets/registry';
import { turnPlugin, useLinks } from './use-plugins';
import { plural } from './words';

export function widgetsFrom(plugin: PluginEntry): Widget[] {
  const gives = new Set([...plugin.provides, ...plugin.details]);
  const own = plugin.widgets.flatMap(({ id }) => widgetOf(`${plugin.id}:${id}`) ?? []);
  return [...widgets.filter(({ reads }) => reads[0] && gives.has(reads[0])), ...own];
}
const sizeOf = ({ shelf, sizes }: Widget): Size => shelf ?? (sizes.includes('2x1') ? '2x1' : sizes[0]!);
const sourceOf = ({ pick }: Widget) => {
  if (!pick) return undefined;
  const items = listOf(`items:${pick.kind}`) as readonly { id: string }[];
  return (items.find((item) => !pick.only || pick.only(item as never)) ?? items[0])?.id;
};
const facts = (plugin: PluginEntry): [IconName, string][] =>
  (
    [
      ['power', plugin.actions.length && plural(new Set(plugin.actions.map(({ id }) => id)).size, 'action')],
      ['ai', plugin.questions.length && `${plural(plugin.questions.length, 'tool')} for AI`],
      ['bell', plugin.alerts.length && plural(plugin.alerts.length, 'alert')],
      ['note', plugin.pages.length && plural(plugin.pages.length, 'page')],
    ] as [IconName, string | 0][]
  ).filter((fact): fact is [IconName, string] => Boolean(fact[1]));

let added = 0;
const SCALE = 0.68;
export function Shelf({
  plugin,
  on,
  ai,
  needs,
  onFault,
}: {
  plugin: PluginEntry;
  on: boolean;
  ai: boolean;
  needs?: PluginEntry;
  onFault: (text: string) => void;
}) {
  const all = widgetsFrom(plugin);
  const live = useLinks(plugin.id).some(({ state }) => state === 'connected');
  const page = currentBoard();
  const add = async (widget: Widget, size: Size) => {
    try {
      if (!on) await turnPlugin(plugin.id, true);
      const source = sourceOf(widget);
      const placed: Placed = {
        id: `new-${widget.id}-p${++added}-${Date.now().toString(36)}`.slice(0, 120),
        kind: widget.id,
        size,
        ...(source && { source }),
      };
      changeBoard((list) => [...list, placed]);
      closeView();
      ui.set({ fresh: placed.id });
    } catch (error) {
      onFault(faultOf(error));
    }
  };
  const shown = all.filter((widget) => !widget.pick || sourceOf(widget));
  const told = facts(plugin).filter(([icon]) => ai || icon !== 'ai');
  const note = [
    on && live && shown.length > 0 && page ? `Select a widget to add it to ${page.name}.` : '',
    needs ? `Works with ${needs.name}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <>
      <p className="plug-about">{plugin.about}</p>
      {on && live && shown.length > 0 ? (
        <div className="plug-shelf">
          {shown.map((widget) => {
            const size = sizeOf(widget);
            const ready = isOffered(widget.id);
            return (
              <button
                key={widget.id}
                type="button"
                className="thumb"
                aria-label={`Add ${widget.name}`}
                onClick={() => void add(widget, size)}
              >
                {ready ? (
                  <Mini
                    widget={{ id: `plug-${widget.id}`, kind: widget.id, size, source: sourceOf(widget) }}
                    scale={SCALE}
                  />
                ) : (
                  <span
                    className="mini-box unready"
                    style={{ width: natural(size).width * SCALE, height: natural(size).height * SCALE }}
                  >
                    <Icon name={widget.icon} size={20} />
                  </span>
                )}
                <span>{widget.name}</span>
              </button>
            );
          })}
        </div>
      ) : (
        all.length > 0 && (
          <ul className="plug-names">
            {all.map(({ id, name, icon }) => (
              <li key={id}>
                <Icon name={icon} size={15} /> {name}
              </li>
            ))}
          </ul>
        )
      )}
      {told.length > 0 && (
        <ul className="plug-facts">
          {told.map(([icon, text]) => (
            <li key={text}>
              <Icon name={icon} size={17} />
              {text}
            </li>
          ))}
        </ul>
      )}
      {note && <p className="note">{note}</p>}
    </>
  );
}
