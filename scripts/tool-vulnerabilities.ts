/** Reads what is known about the tools from mise.toml. Rules: docs/security.md */

export interface ToolFinding {
  id: string;
  severity: string;
  summary: string;
  url: string;
}

/** Findings that a person looked at, see docs/known-vulnerabilities.json. */
export interface Reviewed {
  tool: string;
  /** Works only for this version: after an update everything is looked at again. */
  version: string;
  ids: string[];
  reason: string;
  /** The day somebody checked it. */
  checked: string;
}

export interface OsvAnswer {
  vulns?: {
    id: string;
    summary?: string;
    aliases?: string[];
    withdrawn?: string;
    database_specific?: { severity?: string };
  }[];
  next_page_token?: string;
}

export interface GithubAdvisory {
  ghsa_id: string;
  cve_id: string | null;
  html_url: string;
  summary: string;
  severity: string | null;
  withdrawn_at: string | null;
  vulnerabilities: { vulnerable_version_range: string | null }[] | null;
}

interface CvssMetric {
  cvssData?: { baseSeverity?: string };
}

export interface NvdAnswer {
  totalResults: number;
  vulnerabilities: {
    cve: {
      id: string;
      vulnStatus: string;
      descriptions: { lang: string; value: string }[];
      metrics?: Record<string, CvssMetric[]>;
    };
  }[];
}

/** Half a list must not look like the whole one. */
function refuseHalf(isHalf: boolean): void {
  if (isHalf) throw new Error('The answer has more than one page, and we read only the first');
}

export function readOsv(answer: OsvAnswer): ToolFinding[] {
  refuseHalf(Boolean(answer.next_page_token));
  return (answer.vulns ?? [])
    .filter((item) => !item.withdrawn)
    .map((item) => ({
      id: item.aliases?.find((alias) => alias.startsWith('CVE-')) ?? item.id,
      severity: (item.database_specific?.severity ?? 'unknown').toLowerCase(),
      summary: item.summary ?? '',
      url: `https://osv.dev/vulnerability/${item.id}`,
    }));
}

export function readNvd(answer: NvdAnswer): ToolFinding[] {
  refuseHalf(answer.vulnerabilities.length < answer.totalResults);
  return answer.vulnerabilities
    .filter(({ cve }) => cve.vulnStatus !== 'Rejected')
    .map(({ cve }) => ({
      id: cve.id,
      severity: (
        Object.values(cve.metrics ?? {})
          .flat()
          .find((metric) => metric.cvssData?.baseSeverity)?.cvssData?.baseSeverity ?? 'unknown'
      ).toLowerCase(),
      summary: cve.descriptions.find((text) => text.lang === 'en')?.value ?? '',
      url: `https://nvd.nist.gov/vuln/detail/${cve.id}`,
    }));
}

export const GITHUB_PAGE = 100;

export function readGithub(answer: GithubAdvisory[], rust: string): ToolFinding[] {
  refuseHalf(answer.length >= GITHUB_PAGE);
  return answer
    .filter(
      (item) =>
        !item.withdrawn_at &&
        // No range means we do not know, so somebody has to look.
        (item.vulnerabilities ?? [{ vulnerable_version_range: null }]).some((entry) =>
          isRustInRange(rust, entry.vulnerable_version_range ?? ''),
        ),
    )
    .map((item) => ({
      id: item.cve_id ?? item.ghsa_id,
      severity: item.severity ?? 'unknown',
      summary: item.summary,
      url: item.html_url,
    }));
}

const parts = (version: string): number[] => version.split('.').map(Number);

function compare(a: number[], b: number[]): number {
  for (let index = 0; index < 3; index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/**
 * Cargo comes with Rust but has its own number: Rust 1.100 has Cargo 0.101. The last part may
 * differ: Rust 1.71.1 had Cargo 0.72.2. Cargo was ahead there, so we showed too much, not too little.
 */
const cargoOf = ([, minor = 0, patch = 0]: number[]): number[] => [0, minor + 1, patch];

/** Ranges look like `>= 1.87.0, < 1.89.0`. Cargo advisories use both numberings. */
export function isRustInRange(rust: string, range: string): boolean {
  return range.split(',').every((condition) => {
    if (condition.trim() === '') return true;
    const [, sign, text = ''] = /^\s*(<=|>=|<|>|=)\s*(\d+(?:\.\d+){1,2})\s*$/.exec(condition) ?? [];
    if (!sign) throw new Error(`Unknown version range: ${range}`);
    const bound = parts(text);
    const difference = compare(bound[0] === 0 ? cargoOf(parts(rust)) : parts(rust), bound);
    if (sign === '<') return difference < 0;
    if (sign === '<=') return difference <= 0;
    if (sign === '>') return difference > 0;
    if (sign === '>=') return difference >= 0;
    return difference === 0;
  });
}

export function isReviewed(
  id: string,
  tool: string,
  version: string,
  reviewed: readonly Reviewed[],
): boolean {
  return reviewed.some(
    (entry) => entry.tool === tool && entry.version === version && entry.ids.includes(id),
  );
}

/** Pull requests stop only for serious ones, like with libraries. The daily audit shows them all. */
export const isSerious = ({ severity }: ToolFinding): boolean =>
  !['low', 'medium', 'moderate'].includes(severity);
