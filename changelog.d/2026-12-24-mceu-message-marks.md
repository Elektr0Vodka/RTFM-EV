## Update 2026-12-24 (MCEU themes: delivery marks on messages)

Branch `feat/mceu-message-marks`. No migration. Only MCEU Light and MCEU Dark change.

### MCEU themes

- The delivery marks under your own messages now stand out: the check mark and its count are green, `?` (no echo or acknowledgement yet) is amber in channels and in direct messages, and **Failed** stays red. They were thin grey text before.
- The marks keep their shapes (check, question mark, cross with "Failed"), so they can be told apart without colour, and colourblind mode swaps the colours as elsewhere.

### Code

- The channel `?` has a class of its own, `msg-ack-none`. No other theme styles it.
- The rules are in `themes-mceu.css`; `mceuStylesheets.test.ts` checks them and their contrast.
