import type { AnyItem } from '../live/kinds';
import { More, MoreAction } from '../ui/more';
import { useOfferOf } from '../widgets/offers';

export interface RowAction {
  id: string;
  label?: string;
  input?: Record<string, unknown>;
}
export function RowMenu({ item, actions }: { item: object & { name: string }; actions: (RowAction | string)[] }) {
  const offerOf = useOfferOf();
  const on = item as AnyItem;
  const list = actions.flatMap((one) => {
    const wish = typeof one === 'string' ? { id: one } : one;
    const offer = offerOf(on, wish.id);
    return offer ? [{ ...wish, offer }] : [];
  });
  if (!list.length) return null;
  return (
    <More label={`Actions for ${item.name}`}>
      {list.map(({ offer, label, input }) => (
        <MoreAction key={`${offer.id} ${label ?? ''}`} action={offer} on={on} label={label} input={input} />
      ))}
    </More>
  );
}
