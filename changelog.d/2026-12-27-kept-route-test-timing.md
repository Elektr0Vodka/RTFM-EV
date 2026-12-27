## Update 2026-12-27 (tests: the route check interval no longer depends on the clock)

Branch: `fix/kept-route-test-timing`. No migration, nothing in the app changes.

### Tests

- Two tests of **Keep this route** gave the interval 0.3 seconds, which a busy CI machine could use up during the first check. They now hold the wait themselves.
