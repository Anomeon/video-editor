# Video editor

Open a video, mark the start and the end, download the clip. The interface works, but the trimming is still pretended and no file is created, see the [plan](docs/plan.md). The [board](https://github.com/users/Anomeon/projects/1) shows what we are doing now.

## Getting started

You need [mise](https://mise.jdx.dev) and Google Chrome (for tests). mise installs everything else.

```sh
mise trust && mise install
mise run setup
mise run dev
```

Run all checks with `mise run check`.
