# Security

What we protect, with what, and when. Checked on 2026-12-24.

## What we protect against

| Threat | Protection |
|---|---|
| A library is hacked and a malicious version is published | install scripts are off, a 7-day wait, a lockfile |
| A vulnerability is found in a library | OSV-Scanner, Dependabot |
| A vulnerability is found in Node, Rust or ffmpeg | our own check, `scripts/check-tools.ts` |
| A ready-made CI action is hacked | pinning by hash, minimal permissions |
| A password or key leaks | Betterleaks, secrets are unavailable to pull request checks |
| Foreign code gets onto the page | CSP, we serve everything ourselves |
| Someone sends a malicious video | the browser isolates the page itself; on the server we isolate ffmpeg |

OSV-Scanner finds only known problems. The first and third rows protect against a fresh compromise.

## Stage 0: dependencies

- [x] pnpm 12 with a pinned version. Since version 11 [strict settings are on by default](https://github.com/pnpm/pnpm.io/blob/main/blog/releases/11.0.md).
- [x] Install scripts are forbidden. They are allowed only by name and with a reason. Installing a package with an unreviewed script fails (`strictDepBuilds`).
- [x] `minimumReleaseAge: 10080` (7 days in minutes, the default is 1 day). Urgent fixes are let through by name.
- [x] `minimumReleaseAgeStrict: true`: if no version is old enough, installation fails instead of taking a fresh one.
- [x] Transitive dependencies come only from the registry, not from links (`blockExoticSubdeps`, on by default).
- [x] CI runs `pnpm install --frozen-lockfile`.
- [x] Dependabot proposes updates into `dev` with the same 7-day wait. It merges nothing itself. Security fixes skip the wait and target `main`, so we treat them as urgent production fixes, see [board.md](board.md).
- [ ] Tools in `mise.toml` (Node, pnpm and others) are updated by hand: Dependabot does not support mise. Known holes in some of them are checked, see below.

## Stage 0: vulnerabilities

| When | What we do |
|---|---|
| Pull request and release build | a serious (high, critical) vulnerability in what ships to the site blocks |
| Every day | a full check, including development tools. It fails its own run but blocks no pull request |

An exception covers one vulnerability and has a reason and an end date (`ignoreUntil` in OSV-Scanner). After that date the check fails again.

- [x] OSV-Scanner does not tell development tools from what ships to the site. `scripts/check-vulnerabilities.ts` does: it takes the list of shipped libraries from pnpm. A malicious package always blocks. A vulnerability without a score blocks if the library ships to the site.

## Stage 0: vulnerabilities in the tools

The checks above look at libraries, not at the tools that build and run the project. `scripts/check-tools.ts` takes the versions from mise and asks a source for each tool:

| Tool | Source | When |
|---|---|---|
| Node | [OSV](https://osv.dev) | a serious one blocks a pull request, any one fails the daily check |
| Rust, Cargo | advisories of the Rust team: [Rust](https://github.com/rust-lang/rust/security/advisories), [Cargo](https://github.com/rust-lang/cargo/security/advisories) | daily |
| ffmpeg | [NVD](https://nvd.nist.gov) | daily: it is slow and sometimes does not answer |

- **Silence is not success.** Every time we also ask about an old version with a known vulnerability. If the source does not find it, or does not answer, the check fails.
- **What we looked at** is in `known-vulnerabilities.json`: the tool, its version, the ids, why they do not concern us, and the day. After an update of the tool the entry stops working, and the check asks to remove it.
- **The daily check** looks at `main` and `dev`. GitHub reads its schedule only from `main`.
- **After 60 days without activity** GitHub stops the schedule. `wake-audit.yml` turns it on again with the first push. When the site is public, 60 quiet days must not stop the check: move it to our own server before the first deployment.

**What this does not catch.** Databases are late and incomplete: in March 2026 [a hole in Cargo](https://blog.rust-lang.org/2026/03/21/cve-2026-33056/) was only in the Rust blog. Other tools, such as pnpm, are not checked. So we still have to update in time.

## Stage 0: GitHub

- [x] CI actions are pinned by full hash. In March 2026 [almost all versions of the Trivy action were replaced](https://github.com/aquasecurity/trivy/security/advisories/GHSA-69fq-xp46-6x23).
- [x] CI permissions are read-only by default.
- [ ] Deployment secrets are available only to the `main` branch.
- [x] jactionlint checks the CI configuration.
- [x] Betterleaks runs on commit and in CI.
- [x] `main` and `dev` are protected: nothing merges without a green `check`.
- [x] Two-factor login on GitHub. The account owner does this.

## With the first engines: the site

- [ ] CSP: code only from our own domain. WebAssembly will need a separate permission, `wasm-unsafe-eval`.
- [ ] We serve ffmpeg.wasm ourselves, not from a CDN.
- [ ] Page isolation headers (COOP, COEP): multithreaded ffmpeg.wasm needs them.
- [ ] The user's file name is shown only as text.

## With the server engine

ffmpeg parses other people's files. This is the most dangerous part of the project.

- [ ] ffmpeg runs in a separate container: no network, no administrator rights, a read-only file system except for the working folder.
- [x] Limits on file size, export time, exports at once and stored jobs.
- [ ] Limits on memory and CPU.
- [x] Arguments are passed as a list, not through a shell. We choose file names on disk ourselves.
- [x] ffmpeg reads only local files: a video can contain links to other addresses.
- [x] ffmpeg opens only the formats and codecs that the site opens. It knows hundreds, and each one is a place for a mistake.
- [x] Result links cannot be guessed, and files are deleted automatically.
- [x] Other sites cannot send files to the server: it accepts only a content type that needs its permission, and it never gives one.
- [x] Until ffmpeg is isolated, the server listens only on the developer's own computer.
- [ ] A request limit per address.
- [x] cargo-deny checks Rust dependencies: vulnerabilities, licenses, sources.
- [x] We learn about vulnerabilities in ffmpeg every day, see above. Version 9.1 has 28, all in filters, and there is no newer release yet.

## Rule

We break every check on purpose once. A check that has never failed does not count as working.
