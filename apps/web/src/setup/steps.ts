import type { SetupStep } from '@labstead/protocol';
import type { Light } from '../state/ui';
import type { IconName } from '../ui/icon';

export type StepId = SetupStep | 'import';
export interface Step {
  id: StepId;
  name: string;
  icon: IconName;
  light: Light;
}
export const dark: Light = { peak: 0, y: 0.5, wide: 0.3, tall: 0.4 };
export const steps: Step[] = [
  { id: 'account', name: 'Account', icon: 'user', light: { peak: 0.5, y: 0.5, wide: 0.32, tall: 0.42 } },
  { id: 'platform', name: 'Platform', icon: 'layers', light: { peak: 0.56, y: 0.48, wide: 0.35, tall: 0.43 } },
  { id: 'discovery', name: 'Discovery', icon: 'server', light: { peak: 0.6, y: 0.46, wide: 0.38, tall: 0.44 } },
  { id: 'import', name: 'Import', icon: 'download', light: { peak: 0.64, y: 0.45, wide: 0.4, tall: 0.45 } },
  { id: 'plugins', name: 'Plugins', icon: 'puzzle', light: { peak: 0.68, y: 0.44, wide: 0.42, tall: 0.45 } },
  { id: 'credentials', name: 'Credentials', icon: 'key', light: { peak: 0.76, y: 0.42, wide: 0.44, tall: 0.47 } },
  { id: 'updates', name: 'Updates', icon: 'update', light: { peak: 0.81, y: 0.42, wide: 0.45, tall: 0.47 } },
  { id: 'assistant', name: 'Assistant', icon: 'ai', light: { peak: 0.86, y: 0.4, wide: 0.47, tall: 0.48 } },
  { id: 'pages', name: 'Pages', icon: 'paint', light: { peak: 0.98, y: 0.36, wide: 0.5, tall: 0.5 } },
];
export const stepOf = (id: StepId) => steps.find((step) => step.id === id)!;
