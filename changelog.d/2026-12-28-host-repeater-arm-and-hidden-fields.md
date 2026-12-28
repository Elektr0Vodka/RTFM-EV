## Update 2026-12-28 (Host repeater: arming after shadow mode, hidden number fields)

Branch: `fix/host-repeater-arm-and-hidden-fields`. No migration.

### Host repeater

- Arming after shadow mode starts with full allowances. Shadow mode sends nothing, but it did use up the advert window and advert limiter per node, the rate limits per type, the daily limit of the channel whitelist and throttled rules. The first real packets after arming could be dropped for that, with an advert window for up to its full length.
- What was really heard stays: packets already seen, the newest advert time per node and the airtime per neighbour.
- An automatic re-arm after a reconnect keeps all counts, also those of the rules by public key and the checks per conversation.
- A forward counts for the rules by public key, the login check and the unanswered requests once it was given to the radio, also when an error follows. One that still waited for the radio when the repeater was disarmed does not count.
- An empty number in a field that is hidden with its check no longer blocks **Save**. The field gets its default back. This was so for **How far ahead an advert may be stamped** and **Hour of the daily check**.
