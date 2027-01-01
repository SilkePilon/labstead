import { change, useAccounts } from '../access/accounts';
import { OwnPane } from '../access/OwnPane';
import { useMay, useMe } from '../live/hooks';
import { Icon } from '../ui/icon';
import { Frame } from './Sheet';
import '../access/own.css';

export default function Account() {
  const me = useMe()!;
  const may = useMay('access');
  const account = useAccounts(may).list?.find(({ id }) => id === me.id);
  return (
    <Frame className="up alone" lead={<Icon name="user" size={18} />} title="Account">
      <OwnPane key={me.name} me={me} account={account} onName={account && ((name) => void change(account, { name }))} />
    </Frame>
  );
}
