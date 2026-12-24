import { expect, test } from 'vite-plus/test';
import {
  GITHUB_PAGE,
  isReviewed,
  isRustInRange,
  isSerious,
  readGithub,
  readNvd,
  readOsv,
  type GithubAdvisory,
  type NvdAnswer,
} from './tool-vulnerabilities.ts';

// The answers below are shortened copies of real ones, taken on 2026-12-24.

const advisory: GithubAdvisory = {
  ghsa_id: 'GHSA-q455-m56c-85mh',
  cve_id: 'CVE-2024-24576',
  html_url: 'https://github.com/rust-lang/rust/security/advisories/GHSA-q455-m56c-85mh',
  summary: 'Arguments of batch files were not escaped on Windows',
  severity: 'critical',
  withdrawn_at: null,
  vulnerabilities: [{ vulnerable_version_range: '< 1.77.2' }],
};

const nvd: NvdAnswer = {
  totalResults: 1,
  vulnerabilities: [
    {
      cve: {
        id: 'CVE-2026-151033',
        vulnStatus: 'Analyzed',
        descriptions: [
          { lang: 'es', value: 'Otro idioma' },
          { lang: 'en', value: 'A read out of bounds in hflip' },
        ],
        // The first kind of score has no `cvssData`.
        metrics: { ssvcV203: [{}], cvssMetricV31: [{ cvssData: { baseSeverity: 'MEDIUM' } }] },
      },
    },
  ],
};

test('reads the answer of OSV', () => {
  const answer = {
    vulns: [
      {
        id: 'GHSA-x786-6gw9-p85p',
        summary: 'Use after free',
        aliases: ['BIT-node-2026-143945', 'CVE-2026-143945'],
        database_specific: { severity: 'CRITICAL' },
      },
      { id: 'GHSA-taken-back', withdrawn: '2026-12-20T00:00:00Z' },
    ],
  };
  expect(readOsv(answer)).toEqual([
    {
      id: 'CVE-2026-143945',
      severity: 'critical',
      summary: 'Use after free',
      url: 'https://osv.dev/vulnerability/GHSA-x786-6gw9-p85p',
    },
  ]);
  expect(readOsv({})).toEqual([]);
});

test('reads the answer of NVD', () => {
  expect(readNvd(nvd)).toEqual([
    {
      id: 'CVE-2026-151033',
      severity: 'medium',
      summary: 'A read out of bounds in hflip',
      url: 'https://nvd.nist.gov/vuln/detail/CVE-2026-151033',
    },
  ]);
});

test('finds Rust versions inside the range of an advisory', () => {
  expect(readGithub([advisory], '1.77.1')).toHaveLength(1);
  expect(readGithub([advisory], '1.77.2')).toEqual([]);
  expect(readGithub([advisory], '1.100.1')).toEqual([]);
  expect(readGithub([{ ...advisory, withdrawn_at: '2024-05-01' }], '1.77.1')).toEqual([]);
});

test('shows an advisory without a range', () => {
  const unknown = { ...advisory, vulnerabilities: [{ vulnerable_version_range: null }] };
  expect(readGithub([unknown], '1.100.1')).toHaveLength(1);
  expect(readGithub([{ ...advisory, vulnerabilities: null }], '1.100.1')).toHaveLength(1);
});

test('refuses half an answer', () => {
  expect(() => readOsv({ next_page_token: 'x' })).toThrow('more than one page');
  expect(() => readNvd({ ...nvd, totalResults: 2 })).toThrow('more than one page');
  const full = Array.from({ length: GITHUB_PAGE }, () => advisory);
  expect(() => readGithub(full, '1.100.1')).toThrow('more than one page');
});

test('understands ranges, with the numbers of Cargo too', () => {
  expect(isRustInRange('1.88.0', '>= 1.87.0, < 1.89.0')).toBe(true);
  expect(isRustInRange('1.89.0', '>= 1.87.0, < 1.89.0')).toBe(false);
  expect(isRustInRange('1.86.0', '>= 1.87.0, < 1.89.0')).toBe(false);
  expect(isRustInRange('1.58.0', '<= 1.58.0')).toBe(true);
  // Cargo 0.97 came with Rust 1.96.
  expect(isRustInRange('1.95.0', '< 0.97.0')).toBe(true);
  expect(isRustInRange('1.96.0', '< 0.97.0')).toBe(false);
  expect(isRustInRange('1.71.0', '>= 1.60.0, < 1.72')).toBe(true);
  expect(isRustInRange('1.72.0', '>= 1.60.0, < 1.72')).toBe(false);
  expect(() => isRustInRange('1.100.1', 'before 1.2')).toThrow('Unknown version range');
});

test('forgets what was reviewed after an update', () => {
  const reviewed = [
    { tool: 'node', version: '26.15.1', ids: ['CVE-1'], reason: 'Not used', checked: '2026-12-24' },
  ];
  expect(isReviewed('CVE-1', 'node', '26.15.1', reviewed)).toBe(true);
  expect(isReviewed('CVE-1', 'node', '26.16.0', reviewed)).toBe(false);
  expect(isReviewed('CVE-2', 'node', '26.15.1', reviewed)).toBe(false);
  expect(isReviewed('CVE-1', 'rust', '26.15.1', reviewed)).toBe(false);
});

test('an unknown severity counts as serious', () => {
  const finding = { id: 'CVE-1', severity: 'high', summary: '', url: '' };
  expect(isSerious(finding)).toBe(true);
  expect(isSerious({ ...finding, severity: 'unknown' })).toBe(true);
  expect(isSerious({ ...finding, severity: 'moderate' })).toBe(false);
});
