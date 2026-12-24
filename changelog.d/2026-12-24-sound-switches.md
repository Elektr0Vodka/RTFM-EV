## Update 2026-12-24 (a sound switch per event)

Branch: `feat/sound-switches`. Migration `_197` (`app_settings.sound_events`).

### Notifications and sound

- The single **Mention & DM sound** switch is now **Sounds per event**: direct message, mention, channel message, room post, battery low and packet tick, each with its own switch, sound and **Test** button. The volume and the uploaded sound stay shared.
- Nothing changes on upgrade: direct messages, mentions and room posts keep your switch and sound, the other events start off.
- **Mention** has three modes: **Always, also on muted channels**, **On** and **Same as a channel message**.
- **Battery low** plays once when your own radio or a watched node drops low. **Packet tick** is at most four a second and stays quiet while the live feed sound or the soundscape plays.
- In multi-radio mode the gateway only raises the sound for a new DM or mention when that radio's own switch for it is on.
- API: `mention_sound_enabled` and `mention_sound_choice` in `/api/settings` are replaced by `sound_events`.
