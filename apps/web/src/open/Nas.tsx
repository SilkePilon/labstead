import { useItems } from '../live/hooks';
import type { View } from '../state/ui';
import { nasOf } from '../widgets/storage/nas';
import List from './List';
import Machine from './Machine';

export default function Nas({ id, ...view }: View) {
  const { items: pools } = useItems('pool');
  const nas = nasOf(useItems('machine').items, pools, id);
  return nas ? <Machine {...view} name="machine" id={nas.id} /> : <List name="list" id="pool" />;
}
