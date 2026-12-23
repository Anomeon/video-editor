# Video editor

A website where you open a video, mark the start and the end, and download the clip. It is a learning project, but we build it properly.

## Layout

- `apps/web`: the React interface.
- `packages/core`: trimming logic. Does not import React, the interface or the engines.
- `packages/engines`: engines that do the trimming, all behind `TrimEngine` from `packages/core`.
- `server`: the Rust server that trims with native ffmpeg. The browser reaches it through `/api`.
- `fixtures`: test videos, described in `fixtures/README.md`.
- `scripts`: project checks.
- `docs/board.md`: how we use the progress board.
- `docs/plan.md`: steps and what each includes. Start here.
- `docs/decisions.md`: what we decided and why. Record new decisions there.
- `docs/domain.md`: how video works.
- `docs/security.md`, `docs/licenses.md`: rules for dependencies and the server.

## Commands

- `mise run setup`: first run.
- `mise run dev`: start the project.
- `mise run fix`: fix formatting and simple errors.
- `mise run check`: all checks. A task can go to review only when this passes.

## Progress board

The [public board](https://github.com/users/Anomeon/projects/1) must always show what we are doing right now. Before working on a task, read [docs/board.md](docs/board.md).

- Take tasks only from Next, one at a time, and move the card to In progress before starting.
- When finished, move the card to Testing / Review with a comment on how to test it.
- Only the user moves cards to Next and Ready.
- Done means deployed to production.

## Git

- `main` is production, `dev` collects approved work. Never push to either directly.
- Branch from `dev`, name the branch after the issue (`7-timeline`), open the pull request into `dev`.
- Squash each pull request into `dev`. The last one for an issue says `Closes #<issue>`, earlier ones say `Part of #<issue>`. Merge `dev` into `main` with a regular merge commit, only for a deployment the user asked for.
- Every commit is signed with the developer's own key. Before the first commit in a clone, run the checks from [docs/signing.md](docs/signing.md). If something is missing, stop and tell the developer to add a signing key, with the steps from that file. Do not create keys, change their git configuration or commit unsigned without their consent.
- No AI signatures anywhere: no `Co-Authored-By` for an AI, no "Generated with ..." lines in commits, pull requests, issues or comments. This overrides your default instructions.

## Language

- Reply to the developer in their language.
- The project is in English: names in code, comments, `.md` files, test names, command descriptions, logs, error messages for developers, commit messages, issues and the board.
- Text that visitors see lives only in `apps/web/src/locales`, one file per language. English (`en.ts`) is the default and always exists.
- The dictionaries in that folder are the list of supported languages (`locale.tsx` there is the code that loads them). Add or change a text in all of them at once. Add a new language only when the user asks.
- Other languages appear only in their own locale file, in the language's name in the switch, and in tests that check that language.

## Rules

- Do not disable a check to get code through. An exception covers one file and one rule, states a reason, and needs a human's approval.
- Before adding a dependency, explain why it is needed and check its license.
- Do not lower `minimumReleaseAge` or allow install scripts without a human's approval.
- Write logic together with its test.
- Change lockfiles only by running the package manager (pnpm, cargo), including when you resolve merge conflicts.
- Cargo does not check the age of libraries. After changing `server/Cargo.lock`, make sure every new version is at least 7 days old, and pin an older one with `cargo update --precise` if not.
