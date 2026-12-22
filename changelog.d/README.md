# Changelog fragments

Each pull request writes its fork changelog entry as a new file in this folder
instead of editing `CHANGELOG-DMC-EV.md`. Parallel pull requests then never
conflict on the top of the changelog, so they can merge without waiting on
each other.

## Writing a fragment

- File name: `YYYY-MM-DD-<branch-slug>.md`, for example
  `2026-12-07-meshdeck.md`. Use the date the work is done and a slug from the
  branch name, so names do not collide.
- Content: one entry in the same format as the entries in
  `CHANGELOG-DMC-EV.md`. Start with a `## Update YYYY-MM-DD (short title)`
  heading, name the branch, and group the changes under `### <area>`
  headings. Mention a migration if there is one.
- One fragment per pull request. Never edit `CHANGELOG-DMC-EV.md` itself in a
  feature pull request.
- A visible change also gets a what's-new stop: one file in
  `frontend/src/buddy/whatsnew/` (how: `frontend/AGENTS.md`, "What's new after
  an update").

## Folding

A maintainer runs `python scripts/fold_changelog.py` now and then (for
example after a batch of merges) in a small pull request of its own. It moves
every fragment into `CHANGELOG-DMC-EV.md`, newest first, above the existing
entries, and deletes the fragment files. `--dry-run` prints the result without
changing anything. This `README.md` is never folded.
