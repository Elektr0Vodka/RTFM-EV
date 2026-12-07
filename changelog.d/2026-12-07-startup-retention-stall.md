## Update 2026-12-07 (retention prune write stall)

Branch `fix/startup-retention-stall`. Backend only, no migration, no setting
changes. Nothing goes over the air.

### Database
- Saving anything (a bookmark, a setting, a received message) no longer waits
  for the retention prune. The prune runs about a minute after every start.
  It deleted old SNMP history in one statement that read the whole
  `snmp_history` table (about 100 MB) while holding the database's only
  write lock: about 10 s on the live instance, and 94 to 114 s on a copy of
  it when the disk was busy.
- Age pruning now finds the old rows on a read connection and deletes them
  in batches of 200 rows, one short write each, so other writes go in
  between. Each batch checks the age again. The rows deleted are the same
  as before.
- Reclaiming free space after a prune (`PRAGMA incremental_vacuum`) now runs
  in steps of 64 pages instead of one go.
- Measured on a copy of the live database. Prune after a start: the longest
  write wait went from 94 to 114 s (disk busy) to 0.29 s. A large prune
  (842k link edge rows, after lowering that retention to 30 days): from
  889 s to 2.7 s; the prune itself takes longer (40 min instead of 29), with
  other writes going in between.
