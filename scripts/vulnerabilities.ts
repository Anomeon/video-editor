/** Reads the OSV-Scanner report. Rules: docs/security.md */

export interface Finding {
  id: string;
  package: string;
  version: string;
  /** CVSS from 0 to 10, undefined if there is no score. */
  score: number | undefined;
  /** Ships to the site, not just used by development tools. */
  shipped: boolean;
}

interface OsvReport {
  results?: {
    packages?: {
      package: { name: string; version: string };
      groups?: { ids: string[]; max_severity?: string }[];
    }[];
  }[];
}

interface PnpmPackage {
  dependencies?: Record<string, PnpmPackage & { from: string; version: string }>;
}

const HIGH = 7;

/** Every `name@version` in `pnpm list --prod --json`, including nested ones. */
export function readShipped(packages: PnpmPackage[]): Set<string> {
  const shipped = new Set<string>();
  const visit = (entry: PnpmPackage) => {
    for (const child of Object.values(entry.dependencies ?? {})) {
      shipped.add(`${child.from}@${child.version}`);
      visit(child);
    }
  };
  packages.forEach(visit);
  return shipped;
}

export function readFindings(report: OsvReport, shipped: ReadonlySet<string>): Finding[] {
  return (report.results ?? []).flatMap((result) =>
    (result.packages ?? []).flatMap((entry) =>
      (entry.groups ?? []).map((group) => {
        const score = Number.parseFloat(group.max_severity ?? '');
        return {
          id: group.ids.find((id) => id.startsWith('MAL-')) ?? group.ids[0] ?? 'no id',
          package: entry.package.name,
          version: entry.package.version,
          score: Number.isNaN(score) ? undefined : score,
          shipped: shipped.has(`${entry.package.name}@${entry.package.version}`),
        };
      }),
    ),
  );
}

/**
 * Blocks serious vulnerabilities in what ships to the site.
 * A malicious package (MAL-) always blocks. No score means we do not know, so a shipped one blocks too.
 */
export function isBlocking(finding: Finding): boolean {
  if (finding.id.startsWith('MAL-')) return true;
  return finding.shipped && (finding.score === undefined || finding.score >= HIGH);
}
