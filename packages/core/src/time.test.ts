import { expect, test } from 'vite-plus/test';
import { formatTime, parseTime } from './time.ts';

test('formats minutes, seconds and hundredths', () => {
  expect(formatTime(0)).toBe('0:00.00');
  expect(formatTime(75.5)).toBe('1:15.50');
  expect(formatTime(3725)).toBe('62:05.00');
});

test('rounding never shows 60 seconds', () => {
  expect(formatTime(59.999)).toBe('1:00.00');
});

test('reads seconds, minutes and hours, with a comma or a dot', () => {
  expect(parseTime('75.5')).toBe(75.5);
  expect(parseTime(' 1:15,5 ')).toBe(75.5);
  expect(parseTime('1:02:05')).toBe(3725);
});

test('reads back what it formats', () => {
  expect(parseTime(formatTime(83.25))).toBe(83.25);
  expect(formatTime(83.25, ',')).toBe('1:23,25');
  expect(parseTime(formatTime(83.25, ','))).toBe(83.25);
});

test.each(['', 'abc', '-5', '1::2', '1:2:3:4', '1e3'])('does not take %j for a time', (text) => {
  expect(parseTime(text)).toBeUndefined();
});
