# Release fragment — uranie/gate-local-publishes

**Packages**: none (repository tooling only)
**Date**: 2026-12-28

## What changed

- `pnpm gate:local` no longer runs a job that publishes through a runner (`npx changeset publish`, `pnpm dlx`, `bunx`), through `semantic-release`, through a quoted shell, or through `git` and `gh` with options before the subcommand (`git -C <dir> push`). It also recognises `git subtree push`, `gh release upload`, `npm unpublish`, `npm deprecate` and `npm dist-tag add`.
- A step that only names a publish (`echo`, a comment, `git commit -m "publish ..."`, `mkdir publish`) still runs.
- What cannot be decided from the command's words is listed above the predicate in `scripts/gate-local.mjs`.
