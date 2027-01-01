import { expect, test } from 'vitest';
import { iconOf } from '../src/read/apps.ts';

const icon = 'https://charts.example.com/icon.png';
const release = (chart: string) => ({ chart, version: '1.0.0', icon });

test('an annotation with a full address is the icon', () => {
  expect(iconOf('https://files.example.com/a.png', ['Shop'], release('shop'))).toBe('https://files.example.com/a.png');
  expect(iconOf('shop.png', ['Shop'], undefined)).toBeUndefined();
});
test('the icon of a chart counts only for the app it is named after', () => {
  expect(iconOf(undefined, ['Home Box', 'home-box'], release('home-box'))).toBe(icon);
  expect(iconOf(undefined, ['My shop'], release('app-template'))).toBeUndefined();
});
