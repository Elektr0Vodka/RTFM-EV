## Update 2026-12-07 (changelog fragments)

Branch `chore/changelog-fragments`. Process change only; no app change, no
migration.

### Repository
- **Changelog entries go in `changelog.d/`.** Each pull request now adds its
  fork changelog entry as its own file (`changelog.d/YYYY-MM-DD-<slug>.md`)
  instead of editing the top of this file. Parallel pull requests no longer
  conflict here, so they can merge without waiting on each other.
  `scripts/fold_changelog.py` folds the fragments into this file, newest
  first, and deletes them. How to write one: `changelog.d/README.md`.
