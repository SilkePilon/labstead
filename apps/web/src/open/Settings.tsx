import { useEffect, useState } from 'react';
import { useMay } from '../live/hooks';
import { Alerts } from '../settings/Alerts';
import { Appearance } from '../settings/Appearance';
import { File } from '../settings/File';
import { General } from '../settings/General';
import { Locked } from '../settings/Locked';
import { Names } from '../settings/Names';
import { SignIn } from '../settings/SignIn';
import { keepPlace, type View } from '../state/ui';
import { Icon } from '../ui/icon';
import { Tabs } from '../ui/tabs';
import { Frame } from './Sheet';
import '../settings/settings.css';

const tabs = [
  { value: 'general', label: 'General', Body: General },
  { value: 'look', label: 'Appearance', Body: Appearance },
  { value: 'names', label: 'Names', Body: Names },
  { value: 'watch', label: 'Alerts', Body: Alerts },
  { value: 'login', label: 'Sign-in', Body: SignIn },
  { value: 'file', label: 'File', Body: File },
];
export default function Settings({ tab: first }: View) {
  const may = useMay('access');
  const [tab, setTab] = useState(tabs.some(({ value }) => value === first) ? first! : 'general');
  useEffect(() => keepPlace({ tab }), [tab]);
  const { Body } = tabs.find(({ value }) => value === tab)!;
  const lead = <Icon name="settings" size={18} />;
  if (!may)
    return (
      <Frame lead={lead} title="Settings">
        <Locked>Settings need the permission “Manage access”.</Locked>
      </Frame>
    );
  return (
    <Frame
      lead={lead}
      title="Settings"
      className={`custom-${tab}`}
      bar={<Tabs label="Section" options={tabs} value={tab} onValueChange={setTab} />}
    >
      <Body />
    </Frame>
  );
}
