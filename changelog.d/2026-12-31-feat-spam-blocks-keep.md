## Update 2026-12-31 (Spam Guard: every block can stay until you remove it)

Branch: `feat/spam-blocks-keep`. No migration.

### Spam Guard

- For a repeater and a text you block yourself you now choose how long the block lasts, as was possible for a pattern: as long as automatic blocks, 7 days, or **Until I remove it**. The same choice is on a repeater's contact page. A lockdown can last **Until I end it**.
- **Keep** under Active blocks now works on every block, also an automatic one, a text block, one made with **This is spam**, and a repeater block that also stops people you know. The page says so when a block without an end also stops people you know.
- Automatic blocks can stay as well: tick **Until I remove them** at **Repeater blocks last for** or at **Automatic blocks last for** (texts and routes). Off by default. Turned off again, those blocks get an end, except the ones you kept yourself. Above **Most rules at once** the one longest without a catch goes first.
- A duration that was set to its highest value (10 years) used to stop at a week for text blocks. It now means what it says.
