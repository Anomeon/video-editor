/**
 * mise ls --current --json | node scripts/check-tools.ts [--all]
 * Looks for known vulnerabilities in the tools from mise.toml. Without --all only in Node, and only
 * serious ones fail. The other sources are slow, so they are asked once a day.
 */
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  GITHUB_PAGE,
  isReviewed,
  isSerious,
  readGithub,
  readNvd,
  readOsv,
  type GithubAdvisory,
  type NvdAnswer,
  type OsvAnswer,
  type Reviewed,
  type ToolFinding,
} from './tool-vulnerabilities.ts';

interface Tool {
  name: string;
  /** The name in mise.toml. */
  mise: string;
  /** Has a known vulnerability. If the source does not find it, its silence means nothing. */
  vulnerable: string;
  find: (version: string) => Promise<ToolFinding[]>;
}

const ATTEMPTS = 3;
const PAUSE = 10_000;
const TIMEOUT = 40_000;

async function ask<Answer>(url: string, init: RequestInit = {}, attempt = 1): Promise<Answer> {
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT) });
    if (!response.ok) throw new Error(`status ${response.status}`);
    const answer: Answer = await response.json();
    return answer;
  } catch (error) {
    if (attempt === ATTEMPTS) throw new Error(`${url} did not answer`, { cause: error });
    await sleep(PAUSE);
    return ask(url, init, attempt + 1);
  }
}

const askRustTeam = async (repository: string, version: string): Promise<ToolFinding[]> => {
  const token = process.env['GITHUB_TOKEN'];
  const answer = await ask<GithubAdvisory[]>(
    `https://api.github.com/repos/rust-lang/${repository}/security-advisories?per_page=${GITHUB_PAGE}`,
    token ? { headers: { authorization: `Bearer ${token}` } } : {},
  );
  return readGithub(answer, version);
};

const node: Tool = {
  name: 'Node',
  mise: 'node',
  vulnerable: '26.15.0',
  find: async (version) => {
    const body = JSON.stringify({ package: { name: 'node', ecosystem: 'npm' }, version });
    return readOsv(await ask<OsvAnswer>('https://api.osv.dev/v1/query', { method: 'POST', body }));
  },
};

const slowTools: Tool[] = [
  {
    name: 'Rust',
    mise: 'rust',
    vulnerable: '1.77.1',
    find: (version) => askRustTeam('rust', version),
  },
  {
    name: 'Cargo',
    mise: 'rust',
    vulnerable: '1.64.0',
    find: (version) => askRustTeam('cargo', version),
  },
  {
    name: 'ffmpeg',
    mise: 'conda:ffmpeg',
    vulnerable: '7.0',
    find: async (version) => {
      // NVD writes 9.1, mise writes 9.1.0.
      const name = `cpe:2.3:a:ffmpeg:ffmpeg:${version.replace(/^(\d+\.\d+)\.0$/, '$1')}:*:*:*:*:*:*:*`;
      return readNvd(
        await ask<NvdAnswer>(
          `https://services.nvd.nist.gov/rest/json/cves/2.0?resultsPerPage=2000&cpeName=${name}&isVulnerable`,
        ),
      );
    },
  },
];

const list: Record<string, { version: string }[]> = JSON.parse(readFileSync(0, 'utf8'));
const versions = new Map(
  Object.entries(list).flatMap(([name, [entry]]) => (entry ? [[name, entry.version]] : [])),
);

const reviewed: Reviewed[] = JSON.parse(
  readFileSync(new URL('../docs/known-vulnerabilities.json', import.meta.url), 'utf8'),
);

/** Returns whether the tool is fine. */
async function check(tool: Tool, isBlocking: (finding: ToolFinding) => boolean): Promise<boolean> {
  const version = versions.get(tool.mise);
  if (!version) throw new Error(`${tool.mise} is not in mise.toml`);
  const [findings, known] = await Promise.all([tool.find(version), tool.find(tool.vulnerable)]);
  if (known.length === 0) {
    throw new Error(`the source knows nothing about ${tool.vulnerable}, which is vulnerable`);
  }

  const fresh = findings.filter(({ id }) => !isReviewed(id, tool.mise, version, reviewed));
  const blocking = fresh.filter(isBlocking);
  for (const item of fresh) {
    const mark = blocking.includes(item) ? 'BLOCKS' : 'info';
    console.log(`${mark}: ${tool.name} ${version} ${item.id}, ${item.severity}: ${item.summary}`);
    console.log(`  ${item.url}`);
  }
  console.log(
    `${tool.name} ${version}: found ${findings.length}, reviewed before ${findings.length - fresh.length}, blocking ${blocking.length}`,
  );
  return blocking.length === 0;
}

const all = process.argv.includes('--all');
const tools = all ? [node, ...slowTools] : [node];
const results = await Promise.allSettled(
  tools.map((tool) => check(tool, all ? () => true : isSerious)),
);
results.forEach((result, index) => {
  if (result.status === 'rejected') {
    console.error(`${tools[index]?.name}: could not check.`, result.reason);
  }
});
for (const entry of reviewed) {
  if (versions.get(entry.tool) !== entry.version) {
    console.log(`Remove from docs/known-vulnerabilities.json: ${entry.tool} ${entry.version}`);
  }
}
process.exit(results.every((result) => result.status === 'fulfilled' && result.value) ? 0 : 1);
