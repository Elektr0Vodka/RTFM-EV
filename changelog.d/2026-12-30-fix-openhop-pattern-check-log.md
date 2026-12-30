## Update 2026-12-30 (Spam Guard: no more error lines on an OpenHop node)

Branch: `fix/openhop-pattern-check-log`. No migration. Issue #709.

### Spam Guard

- Fixed: with a text pattern blocked, an OpenHop node on the development version logged `Policy validation failed: ... invalid regular expression '('` at every check. That was RTFM-EV asking whether the node knows patterns, not a mistake in your pattern. It now asks in a way the node does not log. On a development build where it cannot, the line names itself as a support check.
- The note under **Until I remove it** now says what such a pattern stops: matching messages from names Spam Guard does not know.
