## Update 2026-12-07 (flaky MCOimg send test)

Branch `fix/mcoimg-nonce-test-flake`. Tests only, no app change.

### Tests
- `test_two_sends_of_the_same_picture_are_two_rows` failed about 1 run in
  255 (CI on #430): each send draws a random nonce that only has to differ
  from the body's own, so two sends of one body could draw the same one and
  the second was stored as the first. The test now fixes the two draws.
