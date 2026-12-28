# Decisions

What we decided, how others do it, and why we do the same or something different.
Statuses: `proposed` → `accepted` → `replaced by D-N`. We do not delete old decisions.

Sources were reviewed on 2026-12-22.

## What we compared with

| Product | What it is | Where it exports | How it trims |
|---|---|---|---|
| [LosslessCut](https://github.com/mifi/lossless-cut) | desktop, a GUI for ffmpeg | locally, ffmpeg | without re-encoding; smart cut is experimental |
| [Kapwing](https://www.kapwing.com/blog/how-we-built-it-scaling-to-100k-projects-a-day/) | cloud editor | mostly the server, ffmpeg (as of 2021) | trimming is a step in the server pipeline |
| [Clipchamp](https://www.w3.org/2021/03/media-production-workshop/talks/soeren-balko-clipchamp-webcodecs.html) | web editor | browser: ffmpeg in WASM + WebCodecs (as of 2021) | not researched |
| [OpenCut classic](https://github.com/OpenCut-app/opencut-classic) | open source, a CapCut alternative | browser: canvas + Mediabunny | renders the scene again |
| [Omniclip](https://github.com/omni-media/omniclip) | open source | browser, WebCodecs | not researched |
| [Mux](https://mux.com/docs/guides/intro-to-clips) | video API | server | two modes: instant by segments, and precise with re-encoding |

## D-1. Export on the server: Rust + ffmpeg

**Status:** replaced by D-9.

**What others do.** Approaches differ.
- Kapwing processes on the server: more cores, and one known environment instead of countless browsers and devices. They name price as the main drawback; for small jobs, transferring the file can cancel out the gain.
- Clipchamp, OpenCut classic and Omniclip process in the browser: the file stays on the device and there is no server rendering to pay for.

**We:** like Kapwing.
- Rust + ffmpeg were given as the project stack.
- One ffmpeg version gives reproducible results and simple tests.

**The cost.** Upload, storage, CPU, privacy. Trimming one file is exactly the kind of small job where the browser is strong.

**When to reconsider.** If privacy, free hosting or an instant result matters more, the browser is better.

## D-2. Two trimming modes: Precise and Fast

**Status:** accepted on 2026-12-22.

**What others do.**
- LosslessCut (an app) copies compressed data without re-encoding: fast and lossless. You can only start at a keyframe, so keyframes are shown as lines on the timeline and you can jump between them.
- Mux (a service) offers a fast imprecise mode and a precise one with re-encoding.
- Smart cut (a method, not a product) re-encodes only the beginning up to the nearest keyframe and copies the rest. In LosslessCut it is experimental: [it does not work for every file](https://github.com/mifi/lossless-cut/issues/126).

**We:** both modes in the first version, with a switch in the interface. Precise comes first, Fast right after it.

| | Precise | Fast |
|---|---|---|
| Start | any frame | snaps to a keyframe |
| End | any frame | almost free, within a few frames |
| Keyframes on the timeline | hidden | shown as lines |
| Export | re-encode | copy |

If the nearest keyframe is far away, Fast shows how much the start will shift and suggests Precise.

**Why.** The imprecision of Fast is visible before export, and the user chooses. Fast alone is not enough: in some files keyframes are 5–10 seconds apart.

**The cost.** Two export paths and tests for both. We need a keyframe list, which Mediabunny reads in the browser.

**Later.** Smart cut became the third mode, Hybrid, on 2026-12-23, see D-17.

## D-3. Preview with `<video>`, no canvas

**Status:** proposed.

**What others do.**
- LosslessCut uses Chromium's regular HTML5 player.
- Kapwing moved to [WebCodecs](https://web.dev/case-studies/kapwing), and OpenCut classic draws on a canvas: they need many layers, effects and smooth transitions.

**We:** like LosslessCut. We have one file and no layers.

**When to reconsider.** Joining clips, overlays, effects. A canvas just for the timeline (thumbnails, waveform) may come earlier.

## D-4. Show the local file without uploading anything

**Status:** proposed.

**What others do.** Kapwing stores media in IndexedDB: more than 90% of media requests are served locally.

**We:** the same idea, but simpler. The player opens the chosen file from disk. The file goes to the server only if the server engine is selected and export is pressed. IndexedDB is unnecessary until we have saved projects.

**The cost.** After a page reload the file must be chosen again.

## D-5. Input is MP4 with H.264/AAC only

**Status:** proposed.

**What others do.** Kapwing accepts almost everything, makes a light copy for preview and exports from the original. They say ingesting files takes a disproportionate amount of development.

**We:** differently. We inspect the file in the browser and refuse clearly. Engines may support more, but we only promise MP4 (H.264/AAC).

**The cost.** Some iPhone videos (HEVC) will not be accepted. This is the first candidate for extension, using the same method: a copy for preview, export from the original.

## D-6. ffmpeg as a separate process with a pinned version

**Status:** proposed, applies to the server engine.

**What others do.** LosslessCut supports [only its own ffmpeg version](https://github.com/mifi/lossless-cut/blob/master/AGENTS.md) and keeps no code for older ones. Kapwing runs processing in Docker.

**We:** the same, one version in a Docker image. A separate process is easier to cancel and to limit in time, and we survive its crashes.

## D-7. One machine and our own queue

**Status:** accepted on 2026-12-23, without SQLite.

**What others do.** Kapwing has autoscaled clusters: standard, premium, GPU, canary. That is an answer to 100 thousand projects a day.

**We:** differently. One server and a limit on concurrent exports. Jobs live in memory: their files are temporary, so there is nothing to restore after a restart.

**When to reconsider.** The queue regularly waits longer than the export itself takes.

## D-8. No Rust logic in the browser

**Status:** accepted on 2026-12-22.

**What others do.** OpenCut moves shared logic into Rust and WASM because it builds both web and desktop.

**We:** differently. We have one client and little logic, and TypeScript calls ffmpeg.wasm directly. Rust is needed only in the server engine. The only shared part will be API types generated from Rust.

## D-9. Three interchangeable engines instead of one

**Status:** accepted on 2026-12-22. Replaces D-1.

**What others do.** We found no user-facing engine choice in the editors we studied. Usually one path is chosen: the browser (Clipchamp, OpenCut classic, Omniclip) or the server (Kapwing).

**We:** differently. Mediabunny, ffmpeg.wasm and a Rust + ffmpeg server sit behind one `TrimEngine` interface, and you can switch between them.

| Engine | Strength | Weakness |
|---|---|---|
| Mediabunny | the browser's own encoder, the file stays on the computer | depends on the browser; keeps the whole result in memory |
| ffmpeg.wasm | many formats, the file stays on the computer | slow encoding: [in the authors' benchmark](https://github.com/ffmpegwasm/ffmpeg.wasm/blob/main/apps/website/docs/performance.md) of an older version, 12–25 times slower than native ffmpeg |
| Rust + ffmpeg | native ffmpeg, one known environment | upload, storage, paying for a server |

**Why.** We want to compare approaches on real videos instead of arguing about them. It also leaves room for Rust.

**The cost.** Three implementations to maintain, so they share the same tests.

**When to reconsider.** If an engine loses everywhere, we remove it.

## D-10. The project is open source for now

**Status:** openness accepted on 2026-12-22. The specific license (GPL-3.0-or-later) is proposed, and the choice is postponed.

**What others do.** OpenCut and Omniclip use MIT, LosslessCut uses GPL-2.0.

**Proposal:** GPL-3.0-or-later. The ready-made ffmpeg.wasm build is GPL-2.0-or-later, which is compatible. Version 3 rather than 2 because Apache-2.0 libraries are compatible with it too.

**The cost.** Others can use the code only on GPL terms.

**If we want to close it.** An author can relicense their own code, but published versions stay open. Other people's code needs their consent, so we should revisit this before accepting outside contributions. For ffmpeg.wasm, see [licenses.md](licenses.md).

## D-11. Tools: pnpm, React, Vite+, Playwright

**Status:** accepted on 2026-12-22.

| Job | We use | Why not something else |
|---|---|---|
| Dependencies | pnpm | npm is less strict: you can use someone else's dependency by accident |
| Interface | React | Solid updates the page faster, but version 2.0 came out in November 2026 and examples are few. The choice does not affect trimming speed |
| Toolset | Vite+ | it contains the same Vite, Vitest, Oxlint and oxfmt, but with one configuration file |
| Build | Vite | Next.js is designed around a server, Webpack needs more configuration, Rsbuild is close but offers no gain |
| Logic tests | Vitest | Jest would need configuration separate from Vite |
| Browser tests | Playwright with regular Chrome | the bundled Chromium [does not support every video format](https://github.com/microsoft/playwright/blob/main/docs/src/browsers.md) |

**Where things are heading.** npm downloads per month, November 2025 → November 2026: Vite 163 → 1167 million, Webpack 141 → 313; Vitest 75 → 784, Jest 141 → 257; pnpm 146 → 1435. Almost everything grew, so we look at the ratios.

**What we dropped during setup.** hk: Vite+ handles the git hook itself. dependency-cruiser: an Oxlint rule checks package boundaries.

## D-12. Branches: `main` and `dev`

**Status:** accepted on 2026-12-22.

**We:** `main` is production, `dev` collects approved tasks, each task has its own branch. The rules are in [board.md](board.md).

**Alternative.** A single `main` with releases started by hand. It is simpler, but it does not show at a glance what is approved and what is already live.

**The cost.** Everything in `dev` ships together, so one task cannot be deployed without the others. An urgent fix has to be merged into both branches.

## D-13. Dependency updates with Dependabot

**Status:** accepted on 2026-12-22.

**We:** Dependabot. It is built into GitHub, needs one file and gives no third party access to the repository.

**Alternative.** Renovate. It also understands `mise.toml`, so it would update Node, Rust and ffmpeg too.

**Our concerns about Renovate** (checked on 2026-12-24):
- **Write access for another company.** The usual app is run by Mend. It [asks for the right](https://docs.renovatebot.com/security-and-permissions) to change code, pull requests and even the GitHub Actions workflows. If Mend is broken into, so are we. Our branch rules stop direct pushes to `main` and `dev`, but not new branches. Reading is not the problem: the repository is public.
- **It would not warn about a hole in Node.** It checks known vulnerabilities [only for libraries](https://docs.renovatebot.com/configuration-options/#osvvulnerabilityalerts) from npm, crates.io and similar registries. A fixed Node looks like an ordinary new version and waits for the 7-day pause.

It is still a normal choice: Vite, Angular and Astro have a Renovate config, Node.js and Playwright have a Dependabot one.

**Ways to use Renovate with less trust:**

| Way | What it gets | The price |
|---|---|---|
| Our own run in GitHub Actions | a token that stays with us | we keep it updated; it can run code from the repository |
| The Forking Renovate app | cannot change our code, but still writes pull requests and issues | fewer features |
| The usual Mend app | can change code and workflows | the least work |

**The cost.** We update the tools in `mise.toml` by hand, and nothing warns us about vulnerabilities in them: Dependabot does not read that file, and our own check looks only at libraries.

**When to reconsider.** Updating `mise.toml` by hand becomes a burden or gets forgotten. Then run Renovate ourselves, only for that file, and keep Dependabot for the rest.

## D-14. Interface: Tailwind and components from shadcn

**Status:** accepted on 2026-12-23.

**We:** Tailwind for styles, Base UI for behavior (focus, keyboard, tooltips), and a few components copied from shadcn (the Mira style) into `apps/web/src/ui`. They are our code now: we keep only what we use and change it freely. The look is our own, dark only, with one bright color for the chosen clip.

**Alternatives.** Our own styles from scratch: the first prototype looked generic and would need its own work on focus and keyboard. A ready-made library such as MUI: its look is harder to change.

**The cost.** We carry fixes from shadcn over by hand. We do not depend on the `shadcn` package: it is a command line tool with 32 dependencies, and we need a few lines of its CSS.

## D-15. English by default, Russian by choice, no translation library

**Status:** accepted on 2026-12-23.

**We:** one dictionary file per language in `apps/web/src/locales`. English is the main one, and TypeScript fails the check if another language misses an entry. The choice is remembered in the browser. We do not guess the language from browser settings. Numbers follow the language: `1:15.50` in English, `1:15,50` in Russian.

**Alternative.** A library such as i18next. It adds plural rules, loading languages on demand and tools for translators. We have about 60 short texts and two languages, so we would not use any of that yet.

**When to reconsider.** A third language, texts with plurals, or a translator who does not work with code.

## D-16. How the Mediabunny engine cuts

**Status:** accepted on 2026-12-23.

- **Same container as the source.** WebM stays WebM, everything else becomes MP4. Fast can then copy the data as it is.
- **The frame at the mark.** Files round frame times, so an exact time may belong to the previous frame. The player and the engine both look 1 ms past the mark (`INSIDE_FRAME`) and always agree on the frame.
- **Sound in Fast.** It is cut in blocks of about 20 ms that do not match the frames. In MP4 we keep the incomplete blocks: the start is hidden by the file format, and the clip may have up to 20 ms of extra sound at the end. WebM cannot hide it, so there we drop them.
- **No silent losses.** If the main picture or sound cannot be processed, the engine refuses. Additional tracks, such as a second language, are not kept.
- **The clip ends where the picture ends.** If the sound is longer, its tail is not included.

**The cost.** The result is collected in memory. A 305 MB clip was fine, larger ones were not tested.

**When to reconsider.** If large results fail, write them to disk part by part, which Mediabunny supports.

## D-17. Hybrid: how a re-encoded start is joined with a copy

**Status:** accepted on 2026-12-23.

**What we do.** Re-encode from the mark to the first keyframe, copy everything after it. If the last frames need a frame after the end of the clip, they are re-encoded too. The sound is copied in one piece, without a join. If there is no keyframe inside the clip, all of it is re-encoded, and the interface says so before the export.

**The join in H.264.** The two parts come from different encoders with different settings, and MP4 stores the settings once per file. We tried three ways:

| Way | Chrome | macOS decoder |
|---|---|---|
| Settings only in the file header | breaks on a real video | breaks on a real video |
| Also inside every keyframe, track type `avc3` | works | does not open |
| Also inside every keyframe, track type `avc1` | works | works |

We use the last one. Strictly by the standard, `avc1` should keep settings only in the header, so an unusual player may still fail. VP8 and VP9 keep the settings in every keyframe anyway.

**Checked.** Copied frames are identical to the source. The joined clips play in Chrome, Firefox, VLC and the macOS decoder.

**Refused, with a suggestion to use Precise:**
- HEVC and AV1: they keep the settings in another way, and we have not tried them. HEVC is what an iPhone records by default.
- Files described as full range of brightness, such as recordings made by Chrome's `MediaRecorder`. The browser encodes only the ordinary range, and the start of the clip would look brighter.

**When to reconsider.** Users often meet a refusal, or a popular player breaks at the join. Then join on the server, with an encoder we can configure.

## D-18. How the server engine works

**Status:** accepted on 2026-12-23.

- **One job, four requests:** upload the file, watch the progress (SSE), download the clip, delete the job. Cancelling is the same deletion: it stops ffmpeg and removes the files. A forgotten job is deleted after 10 minutes.
- **The browser finds the frames.** It reads exact frame times with Mediabunny and sends those, so both engines cut at the same frame.
- **The engine is chosen on the screen,** see D-19. At first it was `?engine=server` in the address.
- **The same ffmpeg for everyone.** Its version is fixed in `mise.toml`, not taken from the system.
- **A simpler AAC search** (`-aac_coder fast`). With the default one ffmpeg 9.1 never finished on our own test video at 192 kbit/s.
- **Hybrid is refused.** It works in the browser, and ffmpeg has no ready command for it.

**The cost.** The whole file is uploaded even for a short clip. To run the project, a developer needs Rust.

**When to reconsider.** Before the server is opened to the internet: ffmpeg has to be isolated first, see [security.md](security.md).

## D-19. The screen shows the plan of the clip, and the engine trims by it

**Status:** accepted on 2026-12-24.

**What we do.** Under the buttons there is a table: what is in the original, what the clip will be, what is copied and what is re-encoded. The engine makes this plan (`TrimEngine.plan`), and in the browser it then trims with the codecs from the same plan. A test trims in every mode on both engines and compares the clip with what the table said.

**Where to trim** is a switch with two positions:
- **Browser + server**, the default. The browser does the work. The server gets the file only when the browser cannot re-encode it, and the screen says so before trimming.
- **Rust server only**, to compare the engines.

**The file is never uploaded silently.** If the browser started and broke on the way, we show an error instead of trying the server.

**What the switch does not solve:**
- a file the browser cannot play does not open at all, because the player and the thumbnails are the browser's own;
- a file refused by Hybrid stays refused: the server has no Hybrid yet.

**Known loss.** Precise turns 10-bit HDR into 8-bit H.264 on both engines. The table shows it. Whether the colors look right, we have not checked.

**When to reconsider.** Before the first deployment: with no server the first position must become "browser only".

## D-20. ffmpeg.wasm works in several threads

**Status:** accepted on 2026-12-28. Not built yet, see issue #4.

**What we do.** We use the multithreaded build, `@ffmpeg/core-mt`. By [its authors' estimate](https://ffmpegwasm.netlify.app/docs/faq) it is typically 2-4 times faster than the single-threaded one. We will measure it ourselves.

**What it needs.** Threads share memory, and browsers give shared memory only to a page isolated from other sites. Otherwise a hostile page could use it to measure time precisely and read other people's data (the Spectre attack). Two headers isolate the page:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

**What we pay.** Pictures, scripts and frames from other sites load only if those sites allow it. Ads, embedded players, analytics and login through a popup may stop working. We have none of these and serve everything ourselves, so today it costs nothing.

**Considered:**
- **One thread.** No headers, but slower.
- **`credentialless` instead of `require-corp`.** Softer: other sites do not have to allow anything, their files just come without cookies. Safari does not support it.

**When to reconsider.** We need something from another site that breaks under these headers. Then isolate only the page with the editor, or go back to one thread.

## Not compared with other products

The choice of axum, SSE and mise rests only on common sense so far.
