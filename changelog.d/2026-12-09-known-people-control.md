## Update 2026-12-09 (Spam Guard: control over Known people)

Branch `feat/known-people-control`. No migration, no new dependency.

### Spam Guard
- New setting **Learn Known people by itself** (Exceptions tab, next to "known
  after"; tunable `learn_known`, default on). Off: Spam Guard adds no new names
  to Known people and counts no messages, including no seeding from stored chat
  on a start or reset. Names already listed stay until they age out or
  **Forget** is clicked. New people never become known by themselves while it
  is off.
- New message action **Add to Known people** on incoming channel messages with a
  sender name, shown while Spam Guard is on. It makes the name known at once
  (its count is set to the "known after" number; a higher count is kept), with
  learning on or off. Refused for a blank name or a name on Never-trusted
  names. Hand-added names age out like learnt ones. The activity feed shows
  "{sender} added to Known people by hand". Backend: `POST /spam-guard/action`
  op `add_known`.

### Docs
- Manual (EN/NL/DE), Spam Guard Exceptions: the new switch and the message
  button. `app/AGENTS.md`: seeding is skipped while `learn_known` is off.
