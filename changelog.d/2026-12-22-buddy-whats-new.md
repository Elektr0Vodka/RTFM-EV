## Update 2026-12-22 (What's new: a short tour after an update)

Branch: `feat/buddy-whats-new`

### Interface

- After an update with visible changes, a bar at the bottom says **RTFM-EV was
  updated** and offers to show them: the buddy walks past the changes this
  browser has not shown yet, at most the 8 newest. **Not now** asks again on the
  next visit, **Skip this update** waits for a later update.
- A change that needs something you do not have (a repeater, an Apprise
  integration) is left out and offered once you do.
- **What's new** in the User Guide and in the buddy menu shows the newest changes
  again at any time. A paused tour picks up the changes of a next update.
- New switch **Offer a tour after an update** under **Settings > Appearance and
  accessibility**, on by default. Kept per browser. A browser that is new to the
  app gets the walkthrough offer only.
- Once a tour card has been shown, no other tour card follows on that visit, also
  not after its tour ended.
- First stops: winter, compressed sending, a location for a new contact, repeater
  login after a reload, Apprise for mentions only, and the summary provider.

### Docs

- User Guide (English, Dutch, German), `docs/features/interface-and-settings.md`,
  `frontend/AGENTS.md` (how to add a stop) and `changelog.d/README.md`: a visible
  change also gets a what's-new stop.

Frontend only: no migration, no new environment variable, nothing goes over the
radio.
