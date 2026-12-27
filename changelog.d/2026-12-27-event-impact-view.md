## Update 2026-12-27 (Event log: compare before and after)

Branch: `feat/event-impact-view`. No migration. New endpoint `GET /api/event-marks/{id}/impact`.

### Event log

- **Compare before and after**: from an event, on its row or in the event itself, the stored values of 1, 3 or 7 days before and after it, side by side with median, middle half and number of points, and a small graph. For your radio or the whole install: packets per hour, noise floor, airtime, receive errors and battery. For a node: the SNR of adverts heard directly and its stored telemetry. For a channel: messages per hour.
- Both sides get the same length. They are shortened, and the view says why, when the window would reach into the future or past what your retention settings keep. A period is shown apart, and an event that is still going on has no after yet.
- With too few points no difference is shown. It shows a difference, never a cause, and lists the other events of the same time.
- Read only: nothing is sent over the radio and nothing is polled. Nothing is ticked until you tick it.
