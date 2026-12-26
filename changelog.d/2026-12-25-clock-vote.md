## Update 2026-12-25 (clock check)

Branch: `fix/clock-vote`. No migration.

### Mesh Health and repeaters

- The clock check now counts only nodes that have been known for some time. Whether this server's clock agrees with the mesh (the note in **Mesh Health > Clocks > Sync clocks...**, and the safeguard of **Set this repeater's clock when it runs behind**) is decided by the nodes heard in the last day that this server first heard more than a day ago. A node that turned up today still shows in the Clocks list with its offset.
- On a new install the check has nothing to go on during the first day: the note then says too few nodes were heard, and the automatic clock setting waits.

### Docs

- The in-app guide (three languages) says which nodes count.

Checked in the tests; not tried against a real repeater.
