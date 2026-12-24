## Update 2026-12-24 (own buddies: the character system)

Branch: `feat/own-buddies`.

Nothing changes on screen yet; the buddies themselves come with the next change.

### Under the hood

- `frontend/src/buddy/own/`: a system for RTFM-EV's own desktop buddies, small 3D figures with a terminal for a head, built from code with three.js (no image, model or font files). One shared body, movements, screen face and parts; a character is a preset, a JSON file with values only that is checked when it is read. Three presets: ElektroVodka, Sarkasper and Richard. Nothing in the app loads it yet.
- Lines in each character's own words for the most common messages and six excuses each, in English, Dutch and German.
- `BuddyFigure` gained an optional `attend` (go to what a line is about), and a buddy body may have a `voice` and report when it is back from wandering off. Sprite buddies are unchanged.

### Tools for making a buddy

- The buddy workshop, `npm run buddies` in `frontend/`: a preview page for every character, its movements and its character-cell output, and review screenshots. Not part of the production build.
- `npm run buddies:new -- <id> "<Name>"` starts a character from the template preset. A test reads every preset file and plays every movement it maps.
- How-to with the preset fields and the house rules for contributed characters: `docs/features/making-a-buddy.md`.
- CI checks the workshop's code (`npm run buddies:check`).
