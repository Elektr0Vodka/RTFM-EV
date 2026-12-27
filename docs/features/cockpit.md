# Cockpit

A full-window scene for a screen nobody is using: your buddy flies a small ship, and everything that moves or lights up in the cockpit is what your own radio hears. Someone walking past can read the state of the mesh from across the room. It is a page under **Monitor** in the sidebar and, when you switch that on, the app's screensaver.

It only shows. Nothing in the cockpit sends anything over the radio, and nothing is asked of the mesh: the jumps and the node facts read what RTFM-EV already stored.

## What you see

- **Outside the window:** one streak for every packet your radio hears, in the colour of its kind (advert, channel message, direct message, request, other) and brighter for a stronger signal. A quiet mesh drifts; a busy one is full warp. When very many packets arrive at once the streaks are sampled: the scene shows the rate and fills up slowly, it never flashes.
- **Scope** (centre): every node heard in the last 24 hours as a mark, by its real direction from your own position (north is up) and on a ring for its hop count (0, 1, 2, 3 or more). The shape of a mark is the node's role. A hollow dashed mark is a direction from a guessed position; a halo is a node first seen in the last ten minutes. A node whose direction is unknown sits on the dashed arc under the rings. Without an own position every node sits on that arc.
- **Radio** (left): noise floor, the last signal, airtime and the battery.
- **Chat** (right): what you allow it to show, see below.
- **Speed** (the strip overhead): packets a minute, divided by kind.
- **Node facts** (small screen): the node the ship is heading for, stopped at or last left.
- **Jumps:** now and then the ship heads for a node heard in the last six hours, drops out of warp, shows that node's stored facts and jumps on.
- **Your buddy:** an own 3D buddy (ElektroVodka, Sarkasper, Richard or one you made) sits in the seat with his back to you. He looks at an instrument that changes, turns round with his seat on a mention or a direct message, braces on an alert and nods off after four minutes without a packet. A buddy that is a flat picture has no back view: the seat gets a high back and he shows on a small cabin screen instead. With the buddy switched off the seat is empty.

## States

| What happens | What the cockpit does |
|---|---|
| The connection to the radio is lost | The engines stop, the cabin lights dim, the radio screen says so and for how long |
| Spam Guard goes into lockdown | A steady band on the chat screen and a steady colour on the cabin's light strips |
| A node watch condition is raised | A steady band on the node facts screen, a steady frame round the scope |
| A distress call nobody acknowledged | A steady band on the chat screen in the alert colour. The caller's name shows only at the chat level "Names and text", on the chat screen and on Watches alike |

Alerts are steady colours. Nothing on a screen changes more than three times a second.

## Chat privacy

A screensaver is seen by whoever walks past, so you choose what the chat screen shows:

| Level | Shows |
|---|---|
| Off | Nothing |
| Counts only (default) | Unread counts for channels and direct messages, whether you were mentioned, how long ago the last message came |
| Names and text | The last lines of channel messages with their sender. A direct message shows its sender and a count; a second switch adds its text |

At every level, and whatever the chat's own show or hide switches say: a message the server flagged (spam, name filter, malformed) never shows, and neither does one from a blocked contact or in a muted channel. These rules are applied each time the screen is drawn, so muting a channel or blocking a contact also takes away lines that were already there. Message text is only kept for the cockpit while the level is "Names and text".

The chat level covers messages and who sent them. A distress call is a message, so who calls shows only at "Names and text", on every instrument. The names of nodes are not covered by it: Node facts and an open node watch on Watches name the node at every level, as the app's own node pages do. Leave those instruments out of a cockpit that hangs where node names should not be read.

## Starting and stopping

- **The page** (**Cockpit** under Monitor, or the command palette): the scene covers the window until you leave with Escape, the **Leave the cockpit** button or the browser's back. **Cockpit settings** opens the settings over the scene. The buttons fade when the pointer rests; below 1024 px they show their icon only, in one row.
- **The screensaver:** Settings > Appearance and accessibility > **Cockpit and screensaver**, or the settings on the page. One choice for the app: **Off**, **Map camera** (the Node Map moves its camera, as before) or **Cockpit** (over any page), and the minutes without input before it starts. Any key, click, touch or real mouse move ends it. The page under it is not touched: the open chat, its scroll position and a half-written message are as you left them, and the key or click that woke the app is not also an action in it. That holds for as long as the key is held: Enter, Space, Backspace and Delete stay without effect until they are let go, however slowly the system repeats a held key, so a held Enter never sends the draft or presses a button. The layer itself is gone within a second (five at most, for somebody who keeps typing). The one cost: on a Mac, Enter let go while Cmd is still down does not report its release, so after waking with Cmd+Enter the next press of Enter within 30 seconds may do nothing.
- **Start screensaver now:** the same screensaver, once, without waiting for the idle time. It changes no setting, so it also works while the choice is Off or Map camera, and it shows what the idle screensaver shows (the same chat level, the same cockpit). Three places: the button on the Cockpit page, the button under the screensaver choice in the settings, and **Start cockpit screensaver** in the command palette (Ctrl+K or Cmd+K; type "cockpit" or "screensaver"). The app has no list of own keyboard shortcuts, so it has no key of its own. It ends like any other run: a key, a click, a touch or a real mouse move, and a distress call. The click, tap or key that starts it does not end it: nothing counts as waking for the first 0.7 seconds and until the mouse and keys have been still for a moment (3 seconds at most), a key that is still held then does not count until it is let go (and stays without effect in the app until then, also after the screensaver has ended), and the mouse counts from where it then is. Under a system that asks for less motion it starts calm, unless you chose a motion yourself.
- **Start in full screen** (the second button beside it) also asks the browser to show the window full screen, and leaves full screen again when the screensaver ends. Leaving full screen yourself (Escape, which the browser keeps for itself) ends the screensaver at once. Where the browser refuses the request (some embedded views) the screensaver starts in the window as it is; where it cannot show a page full screen at all (an iPhone) the button is not there.
- A start by hand is refused, with a message that says why, in four cases: the browser has no WebGL; a part of the page is in full screen (the map, the visualizer: the cockpit would run behind it, so leave full screen first); the map's own screensaver is running (one at a time; end it first); a distress call is open (it would end the screensaver at once). An open dialog and a cursor in a settings field do not hold it back, unlike the start by itself: you asked for it, from that dialog or by leaving that field.
- It does not start by itself while a dialog, a sheet or a menu that waits for an answer is open (a card or panel that leaves the page usable, such as the buddy's tour offer, does not hold it back), while a part of the page is in full screen (the map, the visualizer, the soundscape: the cockpit would run behind it), while the map's own screensaver is running (an orbit or flyover started from a node), while the cursor is in a search or settings field (any field other than the message box: the screensaver takes the focus, and a settings field saves what is in it when it loses the focus), or while a distress call is open.
- A new distress call while the Cockpit page is open closes the page, because the page lies over the whole window, the banner included. Only a call that comes in at that moment does: one that was already open when you opened the page, open calls that are read after the page came up, and acknowledging one of several open calls leave the page where it is.
- A distress call that comes in while it runs ends it, so the banner is seen and read out. The first key, click or mouse move after that is taken as waking the screen and does nothing else in the app, also a second or two later; with no input at all the app is usable again after four seconds. The call is announced to a screen reader at once, from the screensaver's own layer, because the banner in the app is only reachable when the app is back.
- A new message in the chat that is open under the screensaver counts on the chat screen and, for a direct message or a mention, turns the buddy round, like a message in any other chat.
- A fresh install and an upgrade start with the screensaver off. The switch in the Node Map's own settings keeps working: switching it on makes the map camera the screensaver.
- The idle clock only runs while the tab is visible, and the scene stops drawing while the tab is hidden.

## Making it yours

**Customise cockpit** on the Cockpit page opens the editor beside the scene. Every change shows at once, and every control is a native one, so the keyboard does all the pointer does. Escape closes the editor first, then the page.

- **Start from:** the cockpit the app starts with, a ready-made cockpit (Night watch, Traffic desk, Amber pod) or one you saved.
- **Hull:** Dart (the one the cockpit starts with), Barge (heavy pillars and a post down the middle of the windscreen, a wide blunt nose) or Pod (a round nose under an arch of glass). A hull changes the canopy frame and the nose only: the dashboard, the seat and every instrument place stay, so a cockpit keeps its instruments when the hull changes.
- **Instruments:** six places (left, centre, right, the overhead strip and two side screens). Each takes up to four instruments that fit its size; more than one take turns, with the seconds each stays set per place (5 to 120; type the number and leave the field). An empty place folds its screen away (while the editor is open it stays up, on standby, so you can see where it is). With a buddy that is shown on the cabin screen, that screen takes the left side screen.
- **Layout, and what this window shows:** the editor holds the layout choice of the cockpit settings (Auto, Full, Compact) and says which one this window has. The compact layout has three screens (centre, right and the overhead strip). The places without a screen there are marked in the editor, and what stands in them is not left out: their instruments take turns on the right screen, in the order left, right, left side, right side, as far as they fit a screen of that size. An instrument shows once there: if two of those places hold the same instrument it has one turn, and of two Text instruments the first one's line is the one shown. "Seconds each" of the right place sets the turns of that shared screen. Choose Full to give every place its own screen on a narrow window too. The layout belongs to the browser, not to the cockpit, so one saved cockpit serves a wall screen and a phone.
- **Seeing the cockpit while you edit:** in a wide window the editor is a drawer on the right. In a narrow window, and in any window that has the compact layout, it is a sheet along the bottom (two fifths of the height), so the scope and the screen that takes turns stay in view. In every window **Show the cockpit** moves the editor aside to see the whole cockpit, and **Back to the editor** brings it back.
- **Alerts come forward:** when an instrument that shares its screen raises an alert (a distress call on Watches, a lockdown on Protection), it is shown at once and stays up while the alert lasts, whatever the turns are. Afterwards the turns go on.
- **The instruments:** Scope, Radio, Chat, Speed and Node facts as before, and five more: **Protection** (Spam Guard on, off or in lockdown), **Watches** (an open node watch condition and a distress call nobody acknowledged; "All quiet" only when the node watch state could be read, otherwise "No state yet"), **Clock** (the time and date of this browser, and how long the radio has been up), **Packet kinds** (packets a minute by kind, as bars in the streak colours) and **Text** (a line you type, 48 characters at most; it always shows its mark "Your text" and is drawn in the dimmer instrument colour, so a typed line cannot pass for a reading or an alarm; taking the instrument away takes its line out of the cockpit too). They show state the app already holds; none of them asks the mesh for anything.
- **Colours:** off, the cockpit follows the theme as before. On, you set hull, trim, cabin light, instrument colour, screen colour, the tint of space and the streak colour of each packet kind; a colour you do not change keeps the theme's value. Three sets (Amber, Ice, Moss) are a starting point. The editor warns when the instrument colour is too close to the screen colour to read well (contrast under 4.5 to 1), or when the screen colour would hide the colour of an alert. Own colours can never hide an alert: where the instruments or an alert colour would be too close to the screen (under 3 to 1), the cockpit shows a lighter or darker shade of that colour. The dimmer instrument colour (titles, dates, your own text) has the same floor.
- **Space outside:** Streaks (the tunnel), Slow stars or Star field. A packet is a bright streak of its own in all three. A cockpit can carry its own warp strength; otherwise the strength from this browser's cockpit settings is used.
- **Keeping it:** the cockpit on screen is kept in this browser, so the screensaver has it without asking the server and a wall screen and a phone can each show their own. **Save** puts a copy on the server (at most 40), **Save as new** makes a second one, **Delete saved copy** asks once more and leaves the cockpit on screen. A saved cockpit this version cannot read (from a newer version, or damaged) is listed apart, so it can be deleted and does not silently fill the list. When a saved cockpit holds something this version does not know (a hull or an instrument of a newer version), the editor says what it left out; the cockpit opens with the starting hull or an empty place there. Two browsers cannot overwrite each other: if the same cockpit was saved somewhere else since you opened it, that version stays and yours is saved beside it as a copy ("name (2)"). The list follows changes made in another browser. The list of cockpits waits while a save or delete is under way, and so does an editor that was closed and opened again meanwhile. Deleting a cockpit that another browser already deleted counts as done. If a cockpit was deleted somewhere else while you had it open, Save says so, keeps what is on screen and saves it as a new one on the next Save. While a save or delete is under way the buttons wait, so a second click cannot make a second copy, and what you change in the meantime is kept. The settings below then show a switch for each instrument this cockpit has.

Not in this part yet: trinkets, and a share code to pass a cockpit on.

## Settings

All of these belong to the browser you set them in.

| Setting | Choices |
|---|---|
| Screensaver | Off, Map camera, Cockpit |
| Minutes idle | 1 to 120 (shared with the map camera) |
| Start screensaver now, Start in full screen | Buttons, not settings: they start the cockpit once and store nothing |
| Chat on the instruments | Off, Counts only, Names and text; with the last one a switch for direct message text |
| Motion | Full, Calm. Calm has no flying streaks and no camera movement; the instruments keep updating |
| Quality | Normal, Low (fewer streaks, lower frame rate, no glow) |
| Layout | Auto, Full, Compact. Auto picks by the size of the window: a narrow upright one (a phone) starts compact, with the scope, one screen that takes turns and the speed strip. Full and Compact hold on any size; the full set on a phone held upright is small, because the view steps back until every instrument fits |
| Instruments shown | A switch for each instrument the cockpit has. A place without an instrument folds its screen away |
| Warp intensity | How much a packet moves the scene |

Every size of screen has the same choices: nothing is fixed by the kind of device.

**Less motion:** when your system asks for less motion the cockpit starts calm, and the screensaver does not start by itself until you have chosen a motion in the cockpit's settings.

**Colours** follow the theme: a CRT theme gives a phosphor cockpit, an MCEU theme its own accent. With a colourblind mode on, the streak colours come from that palette.

**No WebGL:** the page says so and the screensaver does not start.

## For developers

The scene is in `frontend/src/cockpit/` and is its own lazy-loaded chunk; `frontend/AGENTS.md` has the layout. A preview page with made-up data, for looking at the scene without a backend:

```
cd frontend
npm run cockpit
```

Then open `http://localhost:5197/`. The address picks the state, for example `?theme=crt-green&buddy=clippy&scene=flood` (`scene`: `lost`, `alert`, `distress`, `flood`, `quiet`, `noposition`). `window.lab` in the console drives it (`lab.jump()`, `lab.mention()`, `lab.flood(true)`, `lab.stats()`).
