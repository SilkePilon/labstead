import { expect, it } from 'vitest';
import { pageText } from '../src/state/page-text';

it('writes a page the way homelab.yaml reads it', () => {
  expect(
    pageText({
      id: 'home',
      name: 'Home',
      icon: 'home',
      widgets: [
        { id: '1', kind: 'cpu', size: '2x1' },
        { id: '2', kind: 'machine', size: '1x1', source: 'mini' },
        { id: '3', kind: 'apps', size: '2x2', title: "Alex's apps" },
        { id: '4', kind: 'memory', size: '1x1', warn: 80 },
      ],
    }),
  ).toBe(`pages:
  home:
    name: Home
    icon: home
    widgets:
      - cpu
      - 'machine:mini small'
      - 'apps large "Alex''s apps"'
      - widget: memory
        size: small
        warn: 80
`);
});
