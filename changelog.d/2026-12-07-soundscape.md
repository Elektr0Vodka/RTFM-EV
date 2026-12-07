## Update 2026-12-07 (soundscape)

Branch `feat/soundscape`. Frontend only, no migration. Nothing goes over the
air. The sound engine, the instruments and the nine moods are the work of
Kasper Hägele (Kas), written for the soundscape of EV-Sentinel Dash; here
they play the MeshCore packets RTFM-EV hears.

### Tools
- **Soundscape:** generative music made from the packets the radio hears. A
  sound button in the header plays it on every page; the **Soundscape** page
  under Tools adds a light field (a light per sound, in the colour of its
  packet type, with a count per voice) that goes full screen for a wall
  display, its controls fading when nobody touches it.
- Every packet type is a voice with a loop of its own length: adverts, channel
  messages, direct messages, acks, paths and traces, requests and responses,
  and the rest. A loop speaks on its turn when its type was heard, with more
  notes for more packets. A clearer signal plays a higher note, more hops a
  longer echo, and every packet is also a soft high note at once. A packet
  from a contact with a known position stands where that contact is in the
  stereo image and on the light field.
- Nine moods (Eno, Richter, Richter + beats, Kita Kouhei, Cozy lofi, Boards
  of Canada, Air, Laurent Garnier, Kangding Ray), each on the chords, key and
  tempo of a reference piece, never its melody. A **Music bed** switch turns
  off the held strings, pulse and band, leaving only the packet sounds. Mood,
  volume and bed are kept per browser; the sound never starts by itself.
- All sound is synthesised in the browser with Web Audio, with no audio files.
  The engine loads only when the sound is first wanted.
