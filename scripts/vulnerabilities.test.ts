import { expect, test } from 'vite-plus/test';
import { isBlocking, readFindings, readShipped, type Finding } from './vulnerabilities.ts';

const finding: Finding = { id: 'GHSA-1', package: 'x', version: '1.0.0', score: 7, shipped: true };

test('blocks a serious vulnerability in what ships to the site', () => {
  expect(isBlocking(finding)).toBe(true);
  expect(isBlocking({ ...finding, score: 6.9 })).toBe(false);
  expect(isBlocking({ ...finding, shipped: false })).toBe(false);
});

test('blocks a shipped vulnerability without a score', () => {
  expect(isBlocking({ ...finding, score: undefined })).toBe(true);
});

test('blocks a malicious package even among development tools', () => {
  expect(isBlocking({ ...finding, id: 'MAL-2026-1', shipped: false })).toBe(true);
});

test('reads the OSV-Scanner report', () => {
  const report = {
    results: [
      {
        packages: [
          {
            package: { name: 'x', version: '1.0.0' },
            groups: [{ ids: ['GHSA-1', 'MAL-1'], max_severity: '' }],
          },
        ],
      },
    ],
  };
  expect(readFindings(report, new Set(['x@1.0.0']))).toEqual([
    { id: 'MAL-1', package: 'x', version: '1.0.0', score: undefined, shipped: true },
  ]);
  expect(readFindings(report, new Set())[0]?.shipped).toBe(false);
});

test('collects nested dependencies of the site', () => {
  const list = [
    {
      dependencies: {
        a: { from: 'a', version: '1.0.0', dependencies: { b: { from: 'b', version: '2.0.0' } } },
      },
    },
  ];
  expect([...readShipped(list)]).toEqual(['a@1.0.0', 'b@2.0.0']);
});
