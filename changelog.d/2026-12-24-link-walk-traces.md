## Update 2026-12-24 (Traces in Link walk)

Branch: `feat/link-walk-traces`.

### Mesh Health and node map

- **Link walk** now also uses the traces you ran earlier that came home. Every hop of such a trace shows as a link labelled **traced**, with the average SNR both sides reported, so links between other nodes more often have a colour. Your own measurement still comes first, then a trace, then a neighbour table.
- A link known from a trace is drawn with a dash-dot line, unless your radio measured it or a neighbour table has it.
- A hop that is only known by a short hash counts when it clearly fits one node, and is left out otherwise.
- Still passive: it reads stored traces and never sends one.

### API

- `GET /api/links/{node}` has the new evidence kind `trace`. No migration.
