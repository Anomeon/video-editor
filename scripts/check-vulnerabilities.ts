/** node scripts/check-vulnerabilities.ts [--all]. With --all, any finding fails. */
import { spawnSync } from 'node:child_process';
import { isBlocking, readFindings, readShipped } from './vulnerabilities.ts';

const all = process.argv.includes('--all');

/** A check that did not run must not look successful. */
function run(command: string, args: string[], okCodes: number[]): string {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.error || result.status === null || !okCodes.includes(result.status)) {
    console.error(`${command} did not run properly:`, result.error?.message ?? result.stderr);
    process.exit(2);
  }
  return result.stdout;
}

const shipped = readShipped(
  JSON.parse(run('pnpm', ['list', '-r', '--prod', '--depth', 'Infinity', '--json'], [0])),
);
if (shipped.size === 0) {
  console.error('The list of shipped libraries is empty. Run pnpm install first.');
  process.exit(2);
}

// 0 is clean, 1 means findings.
const report = run(
  'osv-scanner',
  ['scan', 'source', '--format', 'json', '--lockfile', 'pnpm-lock.yaml'],
  [0, 1],
);

const findings = readFindings(JSON.parse(report), shipped);
const failing = all ? findings : findings.filter(isBlocking);
for (const item of findings) {
  const mark = failing.includes(item) ? 'BLOCKS' : 'info';
  const place = item.shipped ? 'site' : 'development';
  console.log(
    `${mark}: ${item.package}@${item.version} ${item.id}, score ${item.score ?? 'unknown'}, ${place}`,
  );
}
console.log(
  `Shipped libraries: ${shipped.size}. Vulnerabilities: ${findings.length}, blocking: ${failing.length}`,
);
process.exit(failing.length > 0 ? 1 : 0);
