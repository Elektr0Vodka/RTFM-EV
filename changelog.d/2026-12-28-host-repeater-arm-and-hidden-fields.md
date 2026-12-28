## Update 2026-12-28 (Host repeater: own allowances for armed mode, pending re-arm, hidden number fields)

Branch: `fix/host-repeater-arm-and-hidden-fields`. No migration.

### Host repeater

- Armed mode and shadow mode each have their own allowances: the advert window and advert limiter per node, the rate limits per type, the daily limit of the channel whitelist, throttled rules, the rules by public key, the checks per conversation, the airtime per minute and the region gate. Until now shadow mode, which sends nothing, used up those of armed mode. The first real packets after arming could be dropped for that, with an advert window for up to its full length.
- Shadow mode in between, or an automatic re-arm after a reconnect, gives no node a new allowance in armed mode.
- Turning off the admin switch or **Re-arm after a radio reconnect** now also cancels a re-arm that still waits for the radio. Before, the repeater could arm by itself, without a confirmation, once the admin switch was turned on again. A new button **Cancel re-arming** does the same.
- A forward counts for the rules by public key, the login check and the unanswered requests once it was given to the radio, also when an error follows. One that still waited for the radio when the repeater was disarmed does not count.
- An empty or out of range number in a field that is hidden with its check no longer blocks **Save**. The field gets its default back.
