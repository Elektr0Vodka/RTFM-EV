# Interface and settings

How the app is laid out, how to change its look, and where the settings live.

Per-screen detail: User Guide sections The layout and Settings ([English source](../../frontend/src/content/manual/en.md#the-layout)).

## Layout and navigation

- **Sidebar:** Favorites (split by node type), Owned, Channels, Contacts, your own Contact Groups, and **Tools**. Tools are grouped by task: Chat tools, Map, Monitor, Packet tools, Network and assets, Protection and Library. Each group folds on its own and remembers it. Section headings are bold and shaded, the group headings inside them are not, so you see what belongs under what; both fold. **Customize sidebar** reorders sections, groups and tools, and hides what you do not use.
- **Favorite tools:** give a page under Tools a star (on hover or keyboard focus at the end of its row, by holding it on a touch screen, or in **Customize sidebar**) and it also shows under **Favorites > Favorite tools**, in an order you set. It shows there even when you hide it under Tools, so you can keep a short list of your own. Stored on the server, so every browser has it.
- **Chat list column (desktop):** from 1100 px wide your chats get their own column between the sidebar and the conversation, and the sidebar keeps only the navigation. Each row shows the avatar or a colored channel tile, the name, the time and the last message ("sender: text"), with unread counts. Filter pills (All, Channels, Contacts, Favorites and one per contact group), a search, sorting by recent activity or name, **Mark all as read**, keyboard navigation, and a fold button that collapses it to a strip of avatars. A long list has a jump rail on its right edge (ticks for favorites, message dates and parts of the alphabet), with a mouse or touchpad. Settings > Appearance and accessibility > **Chat list** has three choices: **Separate column** (every page except Settings), **Separate column, only with chats** (what a new browser starts with: the column shows while a channel, a contact chat or a contact's info page is open; other pages get the full width, and a **Chats** entry in the sidebar and the rail shows the unread count and reopens the last chat; on an open chat it hides the column completely and shows it again) and **In the sidebar**; the choice is per browser. Narrower screens and phones always keep the chats in the sidebar. Drag the right edge of the column to make it wider or narrower (double-click resets it); the width is saved per browser, and the conversation always keeps at least 520 px, the column giving way before the sidebar.
- **Rail:** the sidebar collapses to a narrow rail (the button at the top, or the `[` key) with one icon per tool group. Your favorite tools are below them, and your favourite and recent chats while the chats are in the sidebar (**Chat list** set to **In the sidebar**, or under 1100 px wide); with the chat list column the rail is navigation only. A group icon opens a menu beside it with that group's tools, by mouse or keyboard; a group with one visible tool opens it directly. Settings > Appearance and accessibility > **Collapsed sidebar** switches to **Every tool**, one icon per tool; the choice is per browser. Tablets start with the rail. The expanded sidebar can be made wider or narrower by dragging its right edge (double-click resets it); the width is saved per browser.
- **Command palette:** Ctrl+K (Cmd+K on macOS) jumps to any tool (under the same groups), settings section or conversation.
- **Keyboard shortcuts:** press `?` for the list.
- **Bookmarkable views:** the address follows the view (for example `#map`, `#mesh-health/loops` or `#settings/radio`).
- **Phones:** **Switch chat** in the conversation header (**Chats** in the top bar with an MCEU theme) jumps between recent chats. In portrait the message actions sit under the message, so the text keeps its width. Tap a badge, icon or shortened value to read the explanation a mouse gets on hover.
- **Chat window:** a separate, lighter messaging-only window. See [Chat](chat.md#chat-window).

<img src="../images/phone-sidebar.png" width="300" alt="The sidebar opened on a phone: favorites, channels and contacts">

## Themes and accessibility

Under **Settings > Appearance and accessibility**, or the sun or moon icon in the top bar. Theme and CRT effects are [the same on all your devices](#the-same-on-all-your-devices); font size and accessibility are per browser.

- **Themes**, including DarkDutch, **MCEU Light** and **MCEU Dark** (the look of the EU MeshCore Analyzer, with its own shell on desktop and on phones, described below) and four CRT phosphor themes: CRT Green, CRT Amber, CRT White and CRT Blue.
- **Your themes:** make your own in the [theme editor](making-a-theme.md), with a live preview and contrast warnings, and share them as a file, a text code or a QR code.
- **A new install starts with MCEU Light/Dark**, which is MCEU Light or MCEU Dark after the light or dark setting of your system, and follows it when it changes. An install that already existed keeps its theme, also when nobody ever picked one (that is **Original**). The same holds for a radio you [add to a multi-radio install](../multiple-radios.md#set-up-per-radio): it starts with **Original**. To switch, pick **MCEU Light**, **MCEU Dark** or **MCEU Light/Dark** in the theme list.
- **CRT screen effects:** scanlines, phosphor glow, screen curvature and flicker. They work on top of any theme, default on with a CRT theme, and flicker switches off when the system asks for reduced motion. An option tints the Nova Dark map to the CRT colour.
- **Accessibility**, on top of every theme and per browser, because it depends on the screen: a **colourblind mode** per type (protan, deutan, tritan) for status, map and chart colours, and a **reading font** (OpenDyslexic, Atkinson Hyperlegible or Lexend). Code and packet data keep their fixed-width font.
- **Relative font size** (per browser), **Date & time format** and the **Status bar** (battery display, status dot).
- **Languages:** English, Dutch and German, per browser. Distance units and coordinate format (decimal, DMS or MGRS) are under Settings > Map and location.

The MCEU themes place the controls as the analyzer does, from 769 px wide:

- **Top bar:** connection status, radio menu (with several radios), battery and **Reconnect** on the left; **Search anything** in the middle, which opens the command palette; packet rate, the **Repeating** badge, soundscape and the radio name with its key on the right. In a narrow bar the search gets smaller first, then the radio name, the packet rate and the battery figures drop out.
- **Sidebar:** the app name and the collapse button at the top, level with the top bar; **Settings** at the bottom, with chat window, language (`EN`, `NL` or `DE`) and theme as icon buttons under it. The collapsed rail leaves the language button out.

On phones (up to 768 px) they have one top bar and one drawer:

- **Top bar:** the menu button with a dot for unread chats, the connection status (tap it for the battery, the radio name and key, the packet rate, **Reconnect** and the soundscape), the radio menu (with several radios), a dot that is orange while packets come in, **Chats** with the unread count, and the search, which opens the command palette.
- **Drawer:** your chats, then the tools, then the same foot as on desktop. The **Tools** heading stays at the bottom edge of a long chat list and leads to the tools. **Add Channel/Contact** and **Customize sidebar** are at the top. A swipe from the left edge opens it.
- **Page head:** scrolls away with the page. A chat, the map and pages with a list that scrolls by itself keep theirs.

Contact avatars are rounded squares with a ring in the color of the node type (companion, repeater, room server, sensor or unknown), filled from eight colors of the analyzer. They follow the node type colors of the [map](map.md), including a color you picked and a colorblind mode. Other themes keep round avatars, and channel tiles do not change.

Shared controls look like the analyzer's on every screen width: page tabs are underlined text, the lit choice in a row of segments is a raised surface, chips have small square-ish corners, tables have a quiet head with light lines, figures are large, and the page behind a dialog stays readable. On a wide screen the page title is a large heading.

On the Node Map they replace the buttons on the left and the bar at the bottom (on every screen width) with a row of chips along the top, one card with the options of a layer, and buttons at the bottom right. See [Map](map.md).

![The same channel in the MCEU Dark theme, with the analyzer-style sidebar and message cards](../images/chat-channel-mceu-dark.png)

## Desktop buddy

Clippy and 35 friends (the clippyjs agents plus 26 converted Microsoft Agent characters). On by default with the Windows 95 theme, and offered on every other theme after that. The buddy announces new nodes, low batteries, DMs and mentions, radio disconnects, updates, unacknowledged DMs, integrations that stay disconnected and SNMP nodes that stop answering, and stays on screen while you navigate. Per-topic switches, a mute and daily quiet hours decide when it speaks; **Size** and **Movement** set how large it is and how much it moves. Click it for a menu with a recap of what it said, help for the page on screen, mute and hide.

Three buddies are RTFM-EV's own: ElektroVodka, Sarkasper and Richard, 3D figures with a terminal for a head, built from code (no image files). They walk to what a line is about and knock on the glass there, look at what you attend to, wander off when nothing happens and come back with an excuse, and each has his own wording and speech balloon. The **character editor** (Make your own buddy) builds a buddy from their parts; made buddies are stored on the server (`/api/buddies/made`, at most 24) and can be passed on as a share code.

## The same on all your devices

Six settings are shared by every browser that opens the app: the **theme**, the **CRT effects**, the **map tint**, **Winter**, the **sounds** and the **buddy**. They are stored on the server. Change one and every open browser follows at once; a closed one follows the next time it opens.

- **This device only**, a small box beside each of the six, lets a browser keep its own choice. It starts from what is on screen, and lasts until you untick the box.
- **Settings > Appearance and accessibility > The same on all your devices** says which settings this browser keeps to itself. **Use these settings on all my devices** makes this browser's choices the shared ones; **Follow the shared settings here** drops its own choices. Another browser with its own choice keeps it until you follow the shared settings there.
- **After the update to this version nothing changes on screen.** A browser that was already in use keeps its own theme, CRT effects, map tint, Winter and buddy. The first time you change one of the shared settings there, it asks once whether to follow from now on: **Follow from now on** or **Keep this browser as it is**. A browser that never opened the app before follows without asking.
- Sounds were on the server already, so every browser keeps following those.
- The chat window and the wardrive page use the same choices as the browser they are opened in. The wardrive page takes over a change from another device the next time it loads.
- **Shared by whom:** the app has no user accounts, so there is one set of shared settings per install, for everybody who opens it. With several radios each radio has its own set, like its other settings, and which settings a browser keeps to itself is chosen per radio.
- Font size, colourblind mode and reading font are not shared: they depend on the screen and stay in the browser. The size and movement of the buddy are per browser too.

## Winter

**Settings > Appearance and accessibility > Winter**, or the sun or moon icon in the top bar. Falling snow, snow that settles, a snowman and a small game with him. It is on by itself from 1 December to 6 January (by the clock of the device) and off the rest of the year; with reduced motion set in the system it stays off until you switch it on. **Winter fun** switches all of it.

- **Snowfall**, **Settled snow** and **Snowman** each have their own switch, with sliders for amount, build-up, frost and how often something happens. Frost is off until you choose it, because the ice ends up over the whole window (you can still see through it).
- The snow lies on the bottom of the window. On a phone it lies on top of the message box. On desktop it stays low while a chat is open, so it does not cover what you type.
- A press on a button, link, chat row, form or map is always the app's. A press the winter layer does use (the snowman, a present, the shovel) does not reach what lies under it. Nothing in it sends anything over the radio.
- The switches and sliders are [the same on all your devices](#the-same-on-all-your-devices); scores, unlocked parts and the snowman you built are per browser. A device that asks for reduced motion stays still when Winter is switched on elsewhere, until you switch it on there. It does not show in the chat window or on the radios page, and nothing is downloaded while it is off.

## Guided walkthrough

A buddy shows a new user around in 12 steps, moving next to each part and pointing at it without blocking the page. Start it from the User Guide, the buddy menu, or the one-time offer on a fresh install; pause, resume or end it at any time. It works on every theme and layout, also without a buddy switched on. Two add-on tours show what a MeshCore 1.18 companion and the meshcomod firmware add; each is offered once, the first time such a radio is connected.

After an update with visible changes, a bar offers a **What's new** tour past the changes this browser has not shown yet, at most the 8 newest. **Not now** asks again on the next visit, **Skip this update** waits for a later update. Changes that need something you do not have (a repeater, an Apprise integration) are left out until you do. Replay it from the User Guide or the buddy menu; switch the offer off with **Offer a tour after an update** under Settings > Appearance and accessibility. It is kept per browser, and a new browser starts with everything seen.

## Installed app (PWA)

The app can be installed as a PWA. The installed app shows the unread count on its icon (Windows, macOS, iOS), has a **Reload app** button under Settings > About and links, and offers a reload when the server was updated while it stayed open.

## Branding

Under Settings > Appearance and accessibility, **Branding**: rename the top-bar "RTFM-EV" wordmark, hide it, or upload your own icon (PNG, SVG, ICO or JPEG, up to 128 KB). Branding is stored on the server, so every device sees it. An empty name restores "RTFM-EV"; removing the icon restores the built-in logo.

- The browser tab title and favicon follow the name and icon (the unread badge is drawn over a custom icon too). Hiding the name in the top bar does not hide it from the tab title.
- The name is also used as the installed app's name and the iOS home screen title; the installed app icon stays the built-in logo. Apps already installed may keep the old name until the browser refreshes the manifest or the app is reinstalled.

## Settings

Open Settings with the button in the top bar. A search field at the top finds any setting by name or description. A badge on each group says where it is kept: **This browser**, **Server** (every browser that opens the app) or **Radio** (the connected radio). Changes that save themselves show **Saving...**, **Saved** or **Save failed**.

![Settings, Appearance and accessibility: the section list, the search field, and the theme grid with a This browser badge](../images/settings.png)

| Section | What is in it |
|---|---|
| Radio | Identity, Radio parameters, Messaging (including Max contacts on radio and the mention ticker), Advertising & discovery, firmware features (meshcomod, GPS, command line), OpenHop management |
| Connection | Connection (reconnect, disconnect), Radios (every radio that fed this install), Sign-in redirect |
| Host repeater | The [host repeater](protection.md#host-repeater) |
| OpenHop | Only with an OpenHop node: its configuration, system, updates, policy and plugins |
| Messages and chat | Chat display, Chat parsing, Replace as you type, Unread channel summaries and Translate (model provider) |
| Notifications and sound | [Sounds per event](chat.md#sounds-per-event), Distress alerts, Node watch, New node notifications, Web Push notifications |
| Contacts and channels | Tracked repeater telemetry, Tracked contact telemetry, Contact management (blocking new node types; the blocked list, bulk delete and name lookup are on the Contact Manager page), Loadouts, Keep channels on the radio, Put channels back when disconnecting |
| Protection | Spam Guard switch, Bot lists link, Hide by name pattern, Malformed: sender clock ahead, Malformed: short random text |
| Map and location | Map home view, Line of sight elevation, Map tile cache, Antenna register (Netherlands), External analyzer node overlay, Units and coordinates |
| Appearance and accessibility | Language, The same on all your devices, themes and the theme editor, Branding, Local label, Date & time format, Status bar, Chat list (separate column, column only with chats, or in the sidebar), Jump rail (ticks beside the Contact Manager list, on the chat list column and inside a chat), Collapsed sidebar (groups or every tool), Relative font size, Accessibility, Desktop buddy, Winter |
| Integrations | MQTT and automation, MeshCore TEAM beacon, TAK Stream, Companion bridge, SNMP agent |
| Wardrive | Only with the [wardrive plugin](wardrive.md) on |
| Data and storage | Database overview, Storage cleanup, Data retention, DM decryption, New contacts (hourly limit, cleanup of unused contacts), Backup, Channel Registry and Channel Finder wordlist sync, External analyzers (and, in the Home Assistant add-on, Import from RemoteTerm) |
| About and links | Version, update check, [diagnostics for a bug report](../troubleshooting.md#debug-logs-and-bug-reports) and debug support snapshot, Links and external tools |

Older links to the sections from before this grouping (`#settings/local`, `#settings/radio-app`, `#settings/fanout`, `#settings/database`, `#settings/handy-info`) still open the section that now holds that content.

## Update check

The app checks GitHub for a newer build of this fork and shows a dot on the Settings button when there is one. Switch the outbound check off with `MESHCORE_UPDATE_CHECK_ENABLED=false`.
