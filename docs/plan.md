# First version plan

**Status:** agreed on 2026-12-22. For the reasons, see [decisions.md](decisions.md). For how video works, see [domain.md](domain.md).

## What we are building

A website: open a video, mark the start and the end, download the clip. One of three interchangeable engines does the trimming. You can switch between them and compare them on the same video.

**Out of scope:** joining clips, effects, text, accounts, saved projects, mobile layout, smart cut.

**A failure even if everything runs:** the clip does not start where the interface said it would, or the export silently breaks the sound, rotation or duration.

## Parts

```text
Interface (React): player, timeline, mode, engine, results
        │
Logic (TypeScript, no React): boundaries, snapping, keyframes
        │
Shared TrimEngine interface
   ├─ Mediabunny       browser
   ├─ ffmpeg.wasm      browser
   └─ server           Rust + native ffmpeg
```

Rules:
- the interface does not know which engine is running;
- the logic does not import React or the engines;
- all engines share one keyframe list, read by Mediabunny. In Fast mode the engine receives a start point that is already snapped;
- an engine either does what was asked or refuses with a reason. It never changes the mode silently.

## Layout

```text
apps/web/          interface
packages/core/     logic and TrimEngine
packages/engines/  mediabunny, ffmpeg-wasm, server
server/            Rust, comes with the server engine
fixtures/          short test videos
docs/
AGENTS.md
mise.toml          tool versions and commands
```

## Steps

The order below is the current intention. The [board](board.md) decides what is actually next, so steps after the skeleton have no numbers and new ones can go anywhere.

### Stage 0: skeleton
- `mise run dev` starts the project, `mise run check` checks everything. CI runs the same `check`.
- Checks: types, Oxlint, oxfmt, tests, Knip, Betterleaks, vulnerabilities, CI configuration. Oxlint enforces package boundaries, Vite+ installs the git hook. We break every check on purpose once.
- `AGENTS.md`: goal, boundaries, commands, prohibitions. Short, with details in `docs/`.
- Security: dependencies, vulnerabilities, GitHub. The list is in [security.md](security.md).

**Done when** an empty page passes CI.

**State on 2026-12-22:** everything works locally. CI has not run on GitHub yet because the repository is not published.

### Interface prototype
- A clickable screen with a fake engine: file picker, player, timeline, modes, progress, error, result.
- We carry good components into the project, not the whole prototype.

**Done when** the project owner likes the screen.

### Mediabunny
- Precise mode first, then Fast mode with keyframe lines.
- Progress, cancellation, a clear refusal for unsupported files.
- First of all, test copying from the middle of a file: the documentation is contradictory. If it does not work, Fast mode arrives with ffmpeg.wasm.
- First deployment to the server.

**Done when** the editor is usable at a public address.

### ffmpeg.wasm and comparison
- The second engine. It loads only when selected.
- CSP, isolation headers, ffmpeg.wasm served from our own server, see [security.md](security.md).
- A Licenses page on the site, see [licenses.md](licenses.md).
- An engine switch and a table with time, size and start shift. Both are visible in developer mode.

**Done when** both engines pass the same tests and appear in one table.

### Rust server
- Upload, export, progress, cancellation, download, automatic deletion.
- Limits on size, time and concurrent exports. ffmpeg is isolated because it parses other people's files, see [security.md](security.md).
- Checks: Clippy, rustfmt, cargo-deny. API types are generated from Rust.
- The table shows upload and trimming separately.

**Done when** the third engine passes the same tests.

## Tests

One set of videos and checks for all engines.

Videos: frequent and rare keyframes, no sound, phone rotation, variable frame rate, HEVC, a corrupted file.

We check that:
- the first frame of the result is the right one: test videos show the frame number;
- duration, presence and sync of sound, and rotation are correct;
- cancelling really stops the work;
- an unsupported file gets a clear refusal.

Plus one scenario in a real browser: open, trim, download.

## Deployment

Our own server, Caddy, one domain for the site and the future API. Multithreaded ffmpeg.wasm needs special page headers, which are easy to set on our own server.

## Assumptions

- Chrome is the main browser. We test Safari and Firefox but promise nothing.
- Files up to 1 GB until we measure the real limit.
- Mediabunny is the default engine. Measurements may change that.
- The interface is in Russian.
- The project is open source for now. Licensing details are postponed, see [licenses.md](licenses.md).
