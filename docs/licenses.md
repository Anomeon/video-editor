# Licenses

What we use, on what terms, and what follows from that. Checked on 2026-12-22 against npm and the repositories. These are working notes, not legal advice.

## In short

- An open source project under a GPL-compatible license can use everything in the table if it meets the conditions below.
- A closed project must **not publish the ready-made ffmpeg.wasm build** until the GPL question is settled.
- The project is open source for now. GPL-3.0-or-later is proposed, see D-10 in [decisions.md](decisions.md).

## What we use

| Component | License | Where it runs |
|---|---|---|
| `mediabunny` | MPL-2.0 | browser |
| `@ffmpeg/ffmpeg`, `@ffmpeg/util` | MIT | browser, a wrapper |
| **`@ffmpeg/core`, `@ffmpeg/core-mt`** | **GPL-2.0-or-later** | browser, ffmpeg itself |
| native ffmpeg | LGPL-2.1+ or GPL, depending on the build | our server |
| Rust libraries in `server` | MIT, Apache-2.0, BSD-3-Clause, Unicode-3.0, enforced by `server/deny.toml` | our server |
| React, Vite | MIT | interface and build |
| Base UI (`@base-ui/react`) | MIT | browser, behavior of buttons, tooltips and popovers |
| components in `apps/web/src/ui` | MIT | browser, copied from shadcn and trimmed |
| `cn` | MIT | browser, joins CSS classes |
| `class-variance-authority` | Apache-2.0 | browser, button variants |
| `lucide-react` | ISC | browser, icons |
| Inter (`@fontsource-variable/inter`) | OFL-1.1 | browser, font |
| Tailwind CSS, `tw-animate-css` | MIT | build |
| TypeScript | Apache-2.0 | build |

## ffmpeg.wasm and the GPL

**Why GPL.** ffmpeg itself is LGPL by default. But the ready-made build includes x264 (an H.264 encoder) under the GPL, so [the whole build becomes GPL](https://github.com/FFmpeg/FFmpeg/blob/master/LICENSE.md).

**Why it concerns us.** The site sends the ffmpeg file to the visitor's browser. That is distributing a copy, so the GPL conditions apply.

**What we have to do:**
- include the GPL text and state that ffmpeg.wasm is used;
- give access to the source code of the exact version we distribute, including our changes if there are any.

**What is unclear.** Whether the GPL extends to our own code that calls ffmpeg.wasm. It runs separately and communicates through messages, but there is no definite answer. For a closed project this is a question for a lawyer.

**Ways out if the project becomes closed:**
1. Remove the ffmpeg.wasm engine. It is interchangeable, so the rest keeps working.
2. Build our own version without the GPL parts, under the LGPL. Fast mode does not need x264 because nothing is encoded. LGPL terms are milder, but they still exist.

## ffmpeg on the server

The visitor receives a finished video, not the program, so the GPL duty to provide source code usually does not arise. It does if we distribute a Docker image with ffmpeg.

We do not use builds with `--enable-nonfree`: they cannot be redistributed.

## Mediabunny and MPL-2.0

Fine for a closed project too. If we change the library's own files and distribute them, the source of those files must be open. Our code is not affected.

## Separately: codec patents

A code license grants no codec patent rights. H.264, HEVC and AAC are tied to patent pools. This needs a separate check before any commercial launch.

## Project rules

- New dependency: check the license first, then add a row to the table.
- The site needs a Licenses page with links to source code. It must appear together with ffmpeg.wasm.
- cargo-deny checks the licenses of Rust dependencies once the server exists.
