import { docOf } from '../../live/topics';
import { later, sizes, view, type Widget } from '../kit';

export const assistant: Widget[] = [
  {
    id: 'assistant',
    name: 'Assistant',
    what: 'AI activity and approvals',
    icon: 'ai',
    group: 'General',
    sizes: sizes.SML,
    reads: [],
    when: () => docOf('settings')?.assistant.on ?? false,
    Face: later(() => import('../../assistant/Card')),
    view: view('assistant'),
  },
];
