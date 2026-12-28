<!-- id: overview -->

## Overview

RTFM-EV is a web interface for MeshCore mesh radios. A small server connects to your companion radio (over Serial, TCP or BLE) and you use it from any browser on your network. It is a fork of RemoteTerm that keeps everything RemoteTerm does as a live terminal for a radio, and adds a longer memory: the server database is the system of record, so a radio that stays connected builds up a local history of the mesh that you can browse and analyze.

What you can do with it:

- Send and receive direct messages and channel messages, with reactions, replies, emoji and location sharing.
- Keep more contacts and channels than the radio can hold. Packets are decrypted on the server, so radio limits do not apply to what you can monitor.
- Manage repeaters and room servers from a dashboard.
- Explore the mesh with a map, a packet visualizer, health and trend views, and a searchable packet history.
- Forward data to MQTT, Home Assistant, webhooks and more.

Two things to know before you start:

- **The app manages your radio.** Once a radio is connected, its contacts and channels are imported into the app, and the app decides which contacts stay loaded on the radio. This makes it a poor fit if you swap radios in and out and want each radio to keep its own state. Only battery, noise floor and airtime history is kept per radio (see Swapping radios).
- **Use it on a trusted network only.** There are no user accounts. Anyone who can reach the page can use it. Optional HTTP Basic auth is only a coarse gate and must be paired with HTTPS.

<!-- id: getting-started -->

## Getting started

### Connecting your radio

The server connects to one radio over exactly one transport. You choose it with environment variables when you start the server:

- **Serial (USB):** `MESHCORE_SERIAL_PORT`. `MESHCORE_SERIAL_BAUDRATE` defaults to 115200.
- **TCP:** `MESHCORE_TCP_HOST` and `MESHCORE_TCP_PORT` (default 5000).
- **BLE:** `MESHCORE_BLE_ADDRESS` and `MESHCORE_BLE_PIN` (the PIN is required with BLE: 1 to 6 digits).

If you set none of these, the server looks for a radio on the serial ports by itself. If you set more than one transport, the server refuses to start.

Open the app at `http://localhost:8000` (or the host and port where the server runs). The top bar shows whether the radio is connected.

Notes:

- If you use any MQTT integration on Windows, start the server with `--loop asyncio:SelectorEventLoop`, or MQTT connections will fail.
- Web Push and the Channel Finder need HTTPS when you are not on `localhost`.
- Docker is supported, but running natively is recommended because serial problems have been reported in containers.

### First run

On the first connection the app imports the radio's contacts and channels and starts storing every packet it hears. Messages arrive in real time. Contacts appear as their adverts are heard, so give it a few minutes on a busy mesh.

Good first steps:

1. Open **Settings > Radio** and check the name, radio parameters and location.
2. Add the channels you use (see Messaging).
3. Open **Node Map** and **Mesh Health** once some traffic has been heard.

### Swapping radios

The app remembers every radio that has connected to it. Battery, noise floor and airtime history is stored per radio, so two radios are never blended into one chart. Contacts, channels, packets and messages are shared by all radios.

When a radio connects that this install has not seen before, a prompt asks **A different radio is connected**. Choose **This is a new radio**, or **This replaces an earlier radio** and pick the old one under **Replaces**. A replacement can carry over the **Battery, noise floor and airtime history**, the **Owned nodes** and the **Note** of the earlier radio. Nothing is moved or deleted, and you can change or undo it later under Settings > Connection > Radios. **Decide later** hides the prompt for this browser session. The radio keeps working while you decide.

History recorded before radios were tracked is assigned to the connected radio automatically when the app can tell it is that radio's. Otherwise it asks once, **Whose history is this?**: **Yes, it belongs to this radio**, or **No, keep it separate**. Separate history stays available on My Node as **Before radio tracking**.

### Several radios at once

When the server runs in multi-radio mode, every radio has its own workspace with its own contacts, messages, packets and settings. The channel list is shared: a channel you add or remove in one workspace is added or removed in all of them. The radio name in the top bar opens a list of the other radios; pick one to switch. **Manage radios** opens the radios page, where you add, edit, start, stop and remove radios and read their log. A radio gets its workspace after it has connected once. A number next to the radio name shows how many unread messages wait on the other radios; it is highlighted when a direct message or a mention is among them. The mention and DM sound also plays for another radio if the sound is switched on in that radio's settings. Language and map look are shared by all radios. The theme and the other settings that are the same on all your devices belong to a radio, like its other settings. This mode is off unless the server operator turns it on.

### Language and theme

The interface is available in English, Dutch and German. Switch language with the language menu in the top bar (flag and language code) or under **Settings > Appearance and accessibility**. The choice is saved per browser. The sun or moon icon in the top bar opens the theme picker.

A new install starts with **MCEU Light/Dark**: MCEU Light or MCEU Dark after the light or dark setting of your system, changing along with it. An install that already existed keeps its theme, also when nobody ever picked one (that is **Original**); pick an MCEU theme in the theme picker to switch. With several radios, a radio you add later starts with **Original** too.

The **Windows 95** theme comes with a **Desktop buddy**: Clippy shows up when you pick that theme, until you choose another buddy (Merlin, Bonzi, F1, Genie, Genius, Links, Peedy, Rocky, Rover or one of 26 more, such as Mother Nature, Courtney, Earl or Santa) or **Off** under **Settings > Appearance and accessibility** (below the theme picker) or in the theme dialog from the sun or moon icon. Once you have used Windows 95, the same setting is offered on every theme; other themes start with **Off**, and a buddy you pick there shows on all themes. The buddy stays on screen while you navigate and tells you about new nodes, low batteries (your radio and nodes with telemetry from the last 24 hours, below the threshold you set; nodes set to mains power are skipped), direct messages and @mentions, radio disconnects and available updates. It also tells you when a direct message of yours got no acknowledgement (only when that chat is not on screen), when an integration under **Integrations** has been disconnected for a minute, and when a node you poll over SNMP stops answering. It also gives a short tip the first time you open a page. Before it speaks it plays a fitting animation (an alert for a lost radio, a cheer for a new node), and when the thing it talks about is on screen (the sender's row in the sidebar, the radio status, the battery indicator or the Settings button) it gestures toward it while it talks. A character without a fitting animation hops, shakes, nods or leans instead (not when your system asks for less motion; then it just speaks). In between it stands still, blinks or moves a little every so often, and now and then does a trick. When your system asks for less motion, it moves once after something happened and then stands still. In a browser tab you are not looking at it does not move at all. Click the speech balloon to open what it is talking about. Drag the buddy to move it, with the mouse, a finger or a pen (the spot is remembered per browser), double-click it for a trick (one or two characters have none and just move), and right-click it to send it away until you reload the page. A long press does not send it away; on a touch screen use **Hide until reload** in its menu. A single click on the buddy opens a small menu: **What did I miss?** lists the last 20 lines it said or kept back while it was quiet (click a line to open what it was about), **Help for this page** opens this guide at the section for the page on screen, and the rest mutes it, opens its settings to choose another buddy, or hides it until you reload. The summary line after a quiet period opens the same list when you click it. Escape or a click elsewhere closes the menu. Under **Settings > Appearance and accessibility** you can also switch off kinds of lines under **Tell me about** (direct messages and mentions, new nodes, radio connection, low batteries, watched nodes, integrations and SNMP, updates, page tips), **Mute** the buddy for 15 minutes, 1 hour or until you reload, and set daily **Quiet hours**. While it is quiet nothing gets through; afterwards it tells you in one line what it kept back (page tips are not kept, they come back on a later visit). A low battery warning is not repeated after a reload. On a dark theme a buddy with dark edges gets a thin light outline. 20 of the 26 others (Max, Santa, Gourdy and E-Man, for example) move their mouth while a line appears; their characters came with mouths, the rest did not. With reduced motion set in your system they keep it shut. With a CRT theme the buddy takes on the phosphor colour (RTFM-EV's own buddies keep their own colours) and follows the CRT screen effects (scanlines, glow, curvature and flicker). Each buddy's images are only downloaded when you pick it, and it plays no sounds.

**RTFM-EV's own buddies.** At the top of the buddy list are three characters of our own: **ElektroVodka**, **Sarkasper** and **Richard**. They are small 3D figures with a 1980s terminal for a head; their face is text on that screen. When a line is about something on screen they show the count on their face, walk over to it, knock on the glass there and walk back. They look at what you click, focus or rest the mouse on: they turn to face into the page, glance back over a shoulder now and then, and turn back to you when they have something to say. When nothing happens for a few minutes they wander off the page, and they come back with an excuse when something happens or you return. Each has his own wording for the most common lines, and his own speech balloon. With reduced motion set in your system they stand still and only their face changes. **Make your own buddy** below the buddy picker opens the character editor: start from one of the three, change parts, colours, lettering and the speech balloon, and save. A saved buddy is stored on the server, so every browser of this install can pick it, and its share code lets you pass it on. The 3D code is only downloaded when you pick one of them or open the editor.

**Size and movement.** Under **Settings > Appearance and accessibility**, **Size** makes the buddy **Small**, **Normal** or **Large**, and **Movement** says how much it moves: **Follow the system** (calm when your system asks for less motion), **Always move** or **Keep calm**. Where this guide says what a buddy does with less motion, that is what **Keep calm** gives. Both count for every buddy, also the ones you made, and are remembered per browser.

### Your own theme

**Your themes**, below the built-in ones (**Settings > Appearance and accessibility**, or the theme dialog), holds the themes made on this install. **New theme** opens the theme editor on the theme you use now. The editor stands at the right of the app, or in a sheet from the bottom on a small screen; the app stays usable, so you can walk through it and see every change at once. Until you save, only this page shows them.

- **Import** takes a theme that somebody shared: paste its text code (`RTFMTHEME1:...`), open its file, scan its QR code with the camera (needs HTTPS or localhost) or upload a picture of the QR code. You see the theme first: its name, author and description (whoever sent it wrote those; the app cannot check them), its colors, which color pairs are hard to read or to tell apart, and what this version of the app does not know and left out. Nothing is stored or changed yet.
- **Try it** shows an imported theme on this page only and asks **Keep this theme?** **Keep** stores it and picks it, as **Save and use** does. **Go back**, Escape or 15 seconds without an answer give you the theme from before; a reload does too. **Open in the editor** lets you change it first; it is stored when you save.
- **Share**, behind every theme in the list, gives you a file, a text code and, for a theme that is not too large, a QR code. They hold the theme with its name, author and description, nothing else. The app does not send them anywhere, and nothing goes over the radio.
- **Based on** is the built-in theme that everything you do not change comes from, the page layout too. **Add a light version** or **Add a dark version** gives the theme both; it then follows the light or dark setting of the device. Fonts, shape and effects are the same for both. **Author and description** are plain text, kept with the theme; a file or a copy can bring them along.
- **Colors** has every color in groups. Pick one, or type its value; the arrow behind it goes back to the built-in theme. A warning sign means that your colors make text in or on that color hard to read, or make two colors look alike.
- **Charts**, **Packet types** and **Node types**, the last three groups, show an example above their colors. They are the lines and bars of charts, the packet types in charts and lists, and the ring of a node on the map. The nodes and dots of the Mesh Visualizer have them too. What you do not set stays as it was. A node color picked in the legend of the map goes first.
- **Fonts and shape** has the fonts for text, headings and codes, the rounding of corners, the width and style of lines, shadows, and the CRT screen effects the theme starts with. An effect you do not touch stays as in the built-in theme.
- **Contrast** lists the text colors with what they are on, the hardest to read first. Text needs at least 4.5:1, a line or a dot 3:1. The numbers are for the colors as you chose them, also where the app shows another one. The count on the tab is what your colors made worse than in the built-in theme, which can have weak pairs of its own. At the top it names colors of charts, packets and nodes that are hard to tell apart, also for people who are colorblind. A theme with a lower contrast can be saved. The editor warns, and asks once more when text that has to stay readable is below 3:1 and other browsers get the theme: the shared one, or a stored one that you change. Alarms, errors, buttons and the text of windows are kept readable: where one of them is below 3:1 the app shows the shade that is easiest to read, and this tab says for which. That does not cover text in a shaded box, such as a note or a label, when a theme mixes dark and light surfaces.
- The arrows (or Ctrl+Z and Ctrl+Shift+Z) take a change back and make it again. Close the editor and your changes wait under **Your themes**, in this browser, for each tab its own. When a tab is closed, the next one you open goes on with its changes.
- **Save and use** stores the theme on the server, for every browser of this install (at most 40 themes), and picks it. A theme cannot have the name of a built-in one. Browsers that follow the shared theme get it too, unless you ticked **This device only**. The buttons behind a theme edit, copy and delete it. When another browser saved the same theme while you were changing it, yours becomes a new theme and both are kept. What you change while it is being saved stays in the editor. A theme from a newer version of the app that this one cannot read stays in the list, where you can delete it.
- Colorblind mode and the reading font go before the colors and fonts of a theme. Charts, packet types and nodes then have the colors of that mode.
- Made a theme you cannot read? Open the app with `?theme=reset` in the address, before the `#`. This browser then gets the **Original** theme.

### The same on all your devices

The theme, the CRT effects, the map tint, **Winter**, the sounds, the buddy and the event marks on graphs are shared by every browser that opens the app. Change one and the others follow: at once when they are open, otherwise the next time they open. There are no user accounts, so this counts for everybody who uses this install.

- Tick **This device only** beside one of these settings to keep a different choice in this browser. Untick it to follow the shared one again.
- **Settings > Appearance and accessibility > The same on all your devices** lists what this browser keeps to itself. **Use these settings on all my devices** makes this browser's choices the shared ones. **Follow the shared settings here** drops its own choices.
- A browser that was in use before this existed keeps looking the way it did. When you change one of these settings there, it asks once: **Follow from now on** or **Keep this browser as it is**.
- Font size, colourblind mode and reading font are never shared, because they depend on the screen you use. The size and movement of the buddy are per browser too.

### Winter

From 1 December to 6 January it snows in the app. Snow falls over the page, settles at the bottom of the window (on a phone on top of the message box), and after about a minute a snowman walks in. Switch it on or off with **Winter fun** under **Settings > Appearance and accessibility > Winter** or in the dialog behind the sun or moon icon. The rest of the year, and when your system asks for less motion, it is off until you switch it on. The switches and sliders are the same on all your devices; scores and found parts are kept in this browser. Nothing is ever sent over the radio.

- **Snowfall**, **Settled snow** and **Snowman** can be switched separately. Sliders set the amount, how fast the snow builds up, and how often the snowman talks and someone comes past. **Frost** is off at first; switched on, ice slowly covers the window while a lot of snow lies. Push the snow away and it thaws.
- Click the **shovel** in the snow to pick it up, then push the snow off the edge with the pointer or your finger.
- Click the snowman to knock him apart. Sweep to and fro over the heap to build him up again, and drag his hat, nose, scarf and arms on. In the **Snowman editor** you place every part you have found.
- Bring him down once and you win the **Snowball**: click or tap an empty spot to throw one. 50 hits on passers-by win the **Snowblower**. With **Passers-by** on, Santa flies over now and then and drops a present with a new part.
- **Winter game** shows today's challenge, your scores, the **Node hunt** (hit as many walking nodes as you can in 60 seconds; Escape stops it) and an album of everybody you met and heard.
- The **Winter tools** button halfway down the right edge switches between shovel, snowball, snowblower and **Unarmed** (touching the snow or the snowman then does nothing). It fades after a few seconds; move the pointer there or tap there to bring it back.
- Buttons, links, chats, forms and the map keep working as usual while it snows.

### Guided walkthrough

New to the app? Open the **User Guide** and press **Start guided walkthrough**. A buddy then shows you the main parts in 12 steps: it moves next to the part it is talking about and points at it, a frame marks that part, and a small panel beside the buddy has the text with **Back** and **Next**. Each step opens the page it is about. The walkthrough only navigates: it never types or sends anything.

- **Pause** stops the walkthrough and remembers the step. **Resume walkthrough** in the User Guide, or in the menu that opens when you click your buddy, carries on from there. **End** stops it; you can start it again at any time.
- Nothing is blocked. You can keep using the app while the walkthrough is on, and you can drag the buddy out of the way.
- If you have no buddy switched on, Clippy comes along for the walkthrough only and leaves when it pauses or ends. Your buddy setting does not change. With a buddy of your own, what it would have said during the walkthrough is kept back and summed up afterwards.
- In a browser that has not used the app before, a bar at the bottom of the window offers the walkthrough once: **Start walkthrough**, **Not now** (it asks again on the next visit) or **Don't ask again**.
- As long as you have no channel, the two chat steps are left out.

Two shorter tours show what your radio's firmware adds. Their buttons appear in the User Guide and in the buddy menu once a radio with that firmware has been connected:

- **MeshCore 1.18 tour** (companion firmware 1.18 or newer): the command line in **Settings > Radio** and on **My Node**, the command line of another companion in a chat and in its contact info, the **Remote CLI** permission, and the sensor dashboard. A stop for a contact or a sensor is left out when you have none; the tour opens the companion you heard from most recently, never the Meshcomod contact.
- **meshcomod tour** (meshcomod firmware): the **Meshcomod (DMC-EV)** panel, the CAD button in a chat header, the built-in **Meshcomod** contact (what you send it runs on the radio and never goes out over LoRa), the command line, and the **Companion receive filter** with its counters and backup. Stops for features your build does not have are left out.
- The first time a browser sees such a radio, a card offers that tour once, also when you have used the app before. One card shows at a time, and after **Not now** or **Don't ask again** no other card follows until the next visit.

**What's new** shows the visible changes after an update. When there are changes this browser has not shown yet, a bar at the bottom says **RTFM-EV was updated** with their number. An update without visible changes shows no bar.

- **Show me** walks you past them, **Not now** asks again on the next visit, and **Skip this update** leaves them out: only a later update asks again.
- A tour has at most the 8 newest changes. The last step says how many more there are; the **Changelog-EV** link in **Settings > About and links** has them all.
- A change you cannot use yet (for example without a repeater or an Apprise integration) is left out and offered later, once you can.
- Pause it and it carries on where you left it. If another update came in between, its changes are added.
- The **What's new** button in the User Guide and in the buddy menu shows the newest changes again at any time.
- Switch the bar off with **Offer a tour after an update**, below the theme under **Settings > Appearance and accessibility**. It comes without a buddy too, and not in a browser that is new to the app.

<!-- id: layout -->

## The layout

### Top bar

From left to right the top bar shows the app name, the connection status dot, a **Repeating** badge while the host repeater is armed, and the radio battery when you enable it in **Settings > Appearance and accessibility**. On wide screens it also shows a live packet rate graph, the connection status text, and the radio name with its short public key (click the key to copy the full key). When the radio is disconnected or paused, a **Reconnect** or **Connect** button appears. After an update of the server, a line under the top bar can say that the database is being updated; wait until it goes away and do not restart the server. Then come the **Chat window** button (opens the chat-only window, see below), the **Settings** button (a dot on it means a newer build is available), the language menu and the theme button. The theme button opens a dialog with collapsible sections for the color theme, CRT screen effects, **Accessibility** (colourblind mode and reading font), Winter and the desktop buddy; the sections you open stay open the next time.

With the **MCEU Light** and **MCEU Dark** themes on a desktop or tablet screen the same controls sit elsewhere. The top bar has the connection status, the radio menu (with several radios), the battery and the **Reconnect** button on the left, a **Search anything** field in the middle that opens the command palette, and the packet rate graph, the **Repeating** badge, the soundscape and the radio name with its key on the right. The app name is at the top of the sidebar, with the button that collapses the sidebar beside it. **Settings** is at the bottom of the sidebar, and under it are three buttons: chat window, language (a two-letter code) and theme. The collapsed sidebar has no language button; expand it, or use Settings.

On a phone these two themes have one bar at the top of every page. From left to right: the menu button (a dot on it means unread chats), the connection status, the radio menu (with several radios), a dot that is orange while the radio hears packets, **Chats** with the number of unread messages, and **Search anything**. Tap the connection status for the battery, the radio name with its key, the packet rate, **Reconnect** when the connection is lost, and the soundscape. The menu holds everything else in one list: your chats first, then **Tools**, and at the bottom **Settings** with the chat window, language and theme buttons. The **Tools** heading stays at the bottom edge of a long list; tap it to go to the tools. On most tool pages the page title scrolls away with the page.

On narrow screens a menu button at the far left opens the sidebar. In a conversation the **Switch chat** button (two arrows, left of the name) opens a short list of your favorites and recent conversations; a dot on it means another conversation has unread messages. Tap one to open it, or **All chats** for the full sidebar. With an MCEU theme the **Chats** button in the top bar opens this list, and there is no **Switch chat** button beside the name.

On a phone the chat header keeps the notification bell and the favorite star next to the name. Every other header button (such as Path Discovery, Direct Trace, share location and delete) is in the **More actions** menu (three dots). Held upright, a message shows its **Reply** button; tap the message for the other actions. Tool pages have a **Switch chat** button before their title (not with an MCEU theme).

### Sidebar

The sidebar is the main navigation. Its sections, in default order:

- **Favorites:** favorite channels and contacts, split into Favorite Channels, Favorite Companions, Favorite Repeaters, Favorite Room Servers and Favorite Sensors, plus **Favorite tools**: the pages from Tools you gave a star (see Customize the sidebar).
- **Owned:** contacts whose owner is your own radio, or a radio it replaced when that link carries **Owned nodes**. Only shown when there is at least one.
- **Channels:** your channels. An icon next to the heading opens channel import and export.
- **Contacts:** all contacts, with filter pills for All, Companions, Sensors, Repeaters and Room Servers. While a contact is blocked there is also a **Blocked** pill with their number: it lists the blocked contacts by type, and clicking one opens its page. The other pills leave them out. Nothing they send shows there: no unread count, no mark, no notification. The line under the list opens the Contact Manager, which also has the blocked names and keys that belong to no contact.
- Any **Contact groups** you create.
- **Tools:** the analysis and utility views (see Tools). It starts collapsed; click the heading to open it.

Each section collapses and expands, and so does each group inside one, such as Favorite repeaters, Repeaters under Contacts or a group of tools. A section heading is bold and shaded, a group heading is not; everything under them is an entry. A name too long for the sidebar ends in an ellipsis. (The MCEU themes set the headings apart by colour instead.) Sort buttons on the headers switch between recent activity and alphabetical order. Unread counts and mention markers show on rows, and **Mark all as read** clears them all. Section and group headings in the sidebar total their rows: the solid number is unread messages (red with an @ when one mentions you), the light number is channels and contacts that are new and not opened yet. Point at a number to see which it is. The search box filters channels and contacts by name. When the chats have their own column (see **Chat list** below), it filters the tools and your favorite tools by name instead.

The button at the top left of the sidebar (or the `[` key, when you are not typing in a field) collapses it to a narrow rail and back. The rail shows one icon per tool group (Chat tools, Map, Monitor and so on, in your own order). Click an icon to open a menu beside it with the tools of that group; with the keyboard, Enter, Space or the right arrow opens it, the up and down arrows move, and Escape or the left arrow closes it. The group that holds the open page is marked, and so is the open tool in the menu. A dot on Library means the Channel Finder is running. A group with only one visible tool shows that tool and opens it directly. If you prefer one icon per tool, choose **Every tool** under Settings > Appearance and accessibility > **Collapsed sidebar**; the choice is saved in this browser. On a computer or tablet you can also change the width of the sidebar: drag its right edge, or focus the edge with Tab and use the left and right arrows. Double-click the edge to go back to the normal width; **Reset to defaults** does that too. The width is saved in this browser.

When the chats are in the sidebar (**Chat list** set to **In the sidebar**, or a screen narrower than 1100 pixels), the rail shows below the tools your favorite tools as icons, your favorite chats and then your most recent conversations as small avatars with their unread counts (red for a direct message or a mention). Point at an avatar, or move to it with Tab, to see the name; click it to open the conversation. The rail follows your sidebar settings: hidden sections and favorite groups stay hidden, and blocked contacts and muted channels are left out of the recent list. On tablet widths (768 to 1099 pixels) the sidebar starts as the rail; once you expand or collapse it yourself, that choice is kept on every width until **Reset to defaults**. Favorite tools stay on the rail when the chats have a column of their own.

**Add channel/contact** at the top opens the New Conversation dialog.

### Chat list

On a screen 1100 pixels or wider your chats have their own column between the sidebar and the conversation, and the sidebar keeps only the navigation: **Add channel/contact**, your favorite tools, the Tools groups and Settings. Choose where the chats go under Settings > Appearance and accessibility > **Chat list**: **Separate column** (on every page except Settings), **Separate column, only with chats** (what a new browser starts with) or **In the sidebar** (the sections described above). With **only with chats** the column shows while a channel, a contact chat or a contact's info page is open, and other pages such as the map or Mesh Health get the full width. A **Chats** entry at the top of the sidebar (and in the collapsed rail, as a dot) then shows your unread count, red for a direct message or a mention, and takes you back to the chat you had open last, or the first one in the list. The search, filter, scroll position and folded state of the column are kept while it is hidden. The choice is saved in this browser. On narrower screens and on phones the chats are always in the sidebar, the rail and the menu. You can change the width of this column: drag its right edge, or focus the edge with Tab and use the left and right arrows. Double-click the edge to go back to the normal width; **Reset to defaults** in **Customize sidebar** does that too. The width is saved in this browser. The conversation always keeps at least 520 pixels: on a narrow window this column is made narrower first, then the sidebar, and both get the width you set back on a wider window.

The column lists every channel and contact, newest message first, with your favorites on top. Each row shows the contact's avatar or a colored tile with the channel's initials, the name (your local name for a contact when you gave one), the time of the last message, and that message on one line as "sender: text" (**You:** for your own). Unread messages show as a count, red for a direct message or a mention. A muted channel shows a crossed-out bell. With an MCEU theme contact avatars, here and everywhere else in the app, are rounded squares with a ring in the color of the node type.

- The pills **All**, **Channels**, **Contacts** and **Favorites**, plus one per contact group, filter the list. While a contact is blocked, a **Blocked** pill lists the blocked contacts, without their messages. The search box filters by name, local name or the start of the key.
- The sort button switches between **Recent activity** and **Name**.
- **Mark all as read** (the double check mark) clears every unread count.
- The arrow keys move through the list, Home and End jump to the ends, and Enter opens the chat. From the search box, the Down arrow moves into the list.
- The fold button collapses the column to a narrow strip of avatars with a dot for unread chats; point at one to see its name. The column remembers whether it was folded.

In column mode **Customize sidebar** leaves out Section Order and Favorites Order, which only order the sidebar's chat sections. Contact groups still work there and show as pills in the column.

### Customize the sidebar

The **Customize sidebar** button (next to Add Channel/Contact) lets you:

- Reorder sections, tools and favorite groups (Section Order, Tool Order, Favorites Order). Under Tool Order, the up and down buttons on a group heading move the whole group (Map, Monitor, Packet tools and so on); tools move within their group.
- Hide a section or tool (**Hide from sidebar** / **Show in sidebar**).
- Mark a tool as a favorite with its star. You can do the same in the list itself: point at a tool, or move to it with Tab, and click the star at its end; on a touch screen, hold the tool and choose **Add to favorites**. It then also shows under Favorites > **Favorite tools**, and the same star or press removes it. Under Favorite tools in this panel you set their order.
- Create **Contact groups**. A group becomes its own sidebar section. You add items to groups from the contact or channel info pane, and an item can be in several groups. Deleting a group keeps its contacts and channels. You can rename or delete a group here, under **Contact Manager > Edit groups**, or with the buttons next to it on contact and channel info. A group name has at most 64 characters and upper and lower case count as the same name: renaming a group to the name of another one asks whether to merge the two, and creating a group with a used name adds to that group instead.
- **Reset to defaults** restores the order and shows everything again. Your favorites stay.

A favorite tool stays under Tools too, unless you hide it there: a hidden tool that is a favorite still shows under Favorites. So you can hide what you rarely use, or the whole Tools section, and keep a short list of your own. A page that is switched off, such as Spam Guard, leaves the list and comes back when you switch it on. Favorite tools are stored on the server with the sidebar order, so every browser shows them.

### Command palette

Press Ctrl+K (Cmd+K on macOS) to open the command palette and jump to conversations, settings and tools by typing. Press `[` to collapse or expand the sidebar. Press `?` (or use **Keyboard shortcuts** at the top of this guide) for the list of all shortcuts.

### Explanations on touch screens

Many badges, icons and shortened values carry an explanation that a mouse shows on hover. On a touch screen, tap such an item to show the explanation in a small bubble. Tap it again, tap anywhere else or scroll to close it. Buttons and links are not affected: tapping them does what they are for.

### Conversation pane

The large area on the right shows what you selected: a chat, a contact page, a repeater dashboard or a tool. The browser address follows the view (for example `#map` or `#settings/radio`), so you can bookmark views. With **Reopen last conversation** on (Settings > Messages and chat), loading the bare address reopens your last chat.

### Chat window

The **Chat window** button in the top bar opens a separate, lighter window that only does messaging, laid out like a classic IRC client: conversations on the left, the chat in the middle and the recent senders of that chat on the right. It runs on its own, so you can close the main tab and keep only this window. It does not load the map, the packet feed or the other tools, and it asks the server to leave out the raw packet stream.

Everything in a chat works as in the main app: the chat header buttons, message actions, the composer, room login, contact and channel info, **New** (start a conversation or add a channel) and **Search**. Anything that is not a chat (the map, the Channel Registry, a repeater dashboard, Settings) opens in the main app instead.

The toolbar has these extras:

- **Lines / Bubbles:** classic lines (`[time] <Name> text`) or the regular message bubbles. In lines, click a name to mention that sender and the small dot in front of it to open their contact info.
- **Skin:** **mIRC**, **mIRC dark**, or **App theme** to follow the theme chosen in the main app.
- **Detach:** opens the current chat in a small window of its own.
- **Main app:** opens the full app on the same conversation.

Skin and layout are saved per browser. While a main tab is open, the chat window leaves the mention sound and browser notifications to that tab, so nothing sounds twice. The right-hand list shows who has spoken in the loaded messages; MeshCore channels have no member list.

<!-- id: messaging -->

## Messaging

### Starting conversations

Click **Add channel/contact**. The dialog has these tabs:

- **Contact:** enter a name, the 64-character hex public key, and a type. To fill the key in for you, paste into **Paste analyzer link or public key** a node link of one of your analyzer sites (Settings > Data and storage > External Analyzers), a bare public key, or an `#add-contact` link (below). An unknown link gives a message instead of a guess. Pasting only fills in the form: the contact is added when you click **Create**.
  **Location (optional):** type a latitude and longitude, paste a `lat, lon` pair into either field, or use **Pick on map...**. Give both or neither; `0, 0` counts as none. It is saved as the contact's manual location (the same one you can edit in the contact's info), so it is used only while the node advertises no position of its own (or always, see **Settings > Map and location > Hand-set locations**). Adding a contact that already exists with both fields empty keeps its location. Nothing is transmitted.
- **Add-contact link:** opening `#add-contact?pubkey=<64 hex>&name=<name>` on your RTFM-EV address opens this tab with the key and name filled in. The link never adds the contact by itself, and it is removed from the address bar, so a reload does not open the form again. The name is plain text, up to 32 characters. The type list has Client, Repeater and Room Server; a Sensor cannot be added this way.
- **Contact link:** paste a `meshcore://` link from another MeshCore client. The advert signature is checked before the contact is imported. Nothing is transmitted.
- **Private Channel:** enter a name and a 32-character hex key, or generate a random key. To add a channel somebody shared, paste it into **Channel link** (see **Sharing a channel** below).
- **Hashtag Channel:** join a public hashtag channel. Its key is derived from the channel name, so everyone who types the same name gets the same channel.
- **Bulk Add Channel:** paste several hashtag channel names (one per line, or separated by spaces or commas). This tab only appears when you hold Alt (Option on macOS) while clicking Add Channel/Contact.

Channel names are limited to 32 bytes including the `#`. By default names are normalized to lowercase letters, numbers and dashes. Turn on **Permit capitals, whitespace, and extended characters** to hash the name exactly as typed, which matches other MeshCore clients. When stored packets could not be decrypted yet, the dialog offers to try the new key on them.

### Sharing a channel

Open a channel's info by clicking its name in the chat header. **Share channel** shows a QR code and a `meshcore://channel/add` link that MeshCore apps use to add a channel. **Copy link** copies it and **Save QR image** downloads the code as a PNG. For a private channel the code and link stay hidden until you click **Show QR code**; the two buttons work without showing them. A region set for the channel travels with the link. The link holds the channel key, so anyone who has it can read the channel. The code is made in your browser and nothing is transmitted.

To add a channel from a link, click **Add channel/contact**, open **Private channel** and paste it into **Channel link**. The name and key are filled in, and nothing is added until you click **Create**. A channel link in a chat message shows as the channel name with **Add channel**, which asks first. A channel you already have is left as it is. A link whose name starts with `#` but whose key does not belong to that name is refused. When you already have a channel with the name in the link but another key, the question and the note under **Channel link** say so, because the link then adds a second channel of that name whose key the sender knows. The name is compared as it reads, so characters that cannot be seen make no difference, and the channel gets the name without them. The question also shows how the key starts, to compare with the person who shared it. In the form, **Create** checks your channels again and asks you to click a second time before it adds a channel of a name you already have. If your channels cannot be read, nothing is added. Importing a channel file and adding channels from the community catalog warn in the same way, and want a second click or a yes first.

### Communities and import/export

The icon next to the Channels heading opens **Channel Import / Export**. Export saves your channels as a text file, one per line, and Import reads such a file. Each line is `name - key`; names are written and read exactly as they are, and a hashtag channel's name starts with `#`. A file exported by an earlier version had `#` in front of every name: on import it is removed again from channels whose key does not belong to that hashtag name. A channel you already have is skipped, not renamed. The **Communities** tab lets you join a meshcore-open community by pasting its code or scanning its QR code (camera or image). Community channels use keys derived from the shared secret, so they work with meshcore-open. Camera scanning needs HTTPS or `localhost`.

### Reading and sending

- **Older messages** load when you scroll to the top. When the messages you see do not fill the screen, for example because filters hide most of them, older ones load by themselves until the list can scroll, up to 1,000 messages at a time. To look further back, turn the mouse wheel up or press the line at the top of the list.
- Type in the message box and send. For 30 seconds after sending a channel message you can resend it. Direct messages that get no acknowledgement after all retries show **Failed**.
- **Send later** (the clock button next to **Send**, in direct messages to people) puts the typed message in the **Outbox** instead of sending it now. Choose **When ... is heard again** to send it on the next fresh sighting of that contact (a new direct message from them, or an advert that is newer than the ones already received; an advert that is not newer does not count), or **At a set time...** to pick a day and time. Waiting messages are listed in a strip above the message box, each with what it waits for, **Send now** and **Cancel**; **Whole outbox** in the same menu lists the waiting messages of all contacts. When the moment comes the message is sent like any direct message and appears in the chat. Without an acknowledgement it is tried again after 2, 5, 15 and 30 minutes (a message that waits for the contact also waits until the contact is heard again), 5 tries in all, and then it shows **failed** in the strip with **Try again** and **Remove**. Only one waiting message per contact is on air at a time, and later ones keep their order. Nothing is sent while the radio is disconnected: a time that passed in the meantime is sent late, once the radio is back. The outbox is stored on the server, so it survives a restart and is the same in every browser. A contact with a waiting message is kept on the radio's contact list. Send later is not offered for channels, repeaters, room servers and the meshcomod command contact.
- The **Emoji picker** has search, recent emoji and skin tones. It shows each emoji's byte cost, since messages are size limited.
- Messages the radio would likely truncate, or that may not survive several repeaters, are flagged under the input.
- Messages show their hop count, and with **Show path hop width** on, the width of each hop identifier. Click a message's path to see its route and any echoes that were heard.
- SMAZ-compressed messages from other clients are shown decoded. Images sent by meshcore-open appear as an "Image (not supported)" placeholder.
- **Send compressed (SMAZ)**, the shrink icon in the chat header (in the **More actions** menu on a phone), compresses the text you send in that chat, so a longer message fits in one packet. It is off by default and remembered per chat in this browser. **Only apps that read SMAZ, such as MeshCore Open and RTFM-EV, show these messages. Everyone else sees unreadable text that starts with `s:`**, so use it only where you know what the others run. While it is on, the counter under the message box counts the bytes that go on air and names the size without compression. A message that would not get smaller is sent as plain text, and the line under the box says so. Pictures, GIFs, locations, reactions, distress messages and other messages with their own format are never compressed, and neither is anything sent to a repeater or a sensor. A channel message also stays plain while your radio name has a `:`, `[` or `]` in it, because receivers could not find the compressed part. Your chat, search and replies keep the readable text, and a resend sends the same bytes again.
- **Split messages**: some senders cut a long text into numbered parts, such as `(1/3) ...` (meshmonitor), `[1/3] ...` (mesh-client) or `... (1/3)` (meshcore-bot). RTFM-EV shows such a series as one message: the parts' text joined in order, the numbers removed. Parts belong together when they come from the same sender in the same chat, have the same total and arrive within 10 minutes; a single part on its own, or a number elsewhere in the text, stays as it is. The badge next to the time says **3 parts**, or **2 of 3 received** when a part is missing (shown as `…` in the text). Click it to see each original part with its own time, hops and actions (reply, react, bookmark, delete). A repeated copy of a part is listed as **Duplicate** and not joined twice. This only changes how the chat looks; the stored messages stay as received. Turn it off with **Group split messages** in Settings > Messages and chat. A bare `1/3` at the end of a message is not used by default, since other messages such as battery alerts end like that too; tick **Also group a bare "1/3" at the end** to include it.
- **Chat formatting** from other apps such as MeshCore Open is shown styled: `**bold**`, `__italic__`, `_underline_`, `~~strike~~`, text between three backticks in mono, and colour tags like `[r]red[/r]` (keys lb, bk, gr, r, g, b, y, o, p, w; the colours follow your theme and the colourblind mode). Words like `snake_case` stay as typed. A quote reply (`@[Name] >start of their message` on the first line) shows the quoted message above the reply: click it to jump there. When that message is not loaded, the quoted start is shown with a note. Search, bookmarks, notifications and push show the text without markers. Turn off **Render chat formatting** in Settings > Messages and chat to see messages exactly as received. A reply from MCO Advanced (MCMP) names the exact message it answers: that quote shows even when the message is not loaded, and says it is not found once the message was deleted or aged out. RTFM-EV adds no formatting to what you send. **Reply** puts `@[Name] >first 10 characters...` in the message box, so MeshCore Open and RTFM-EV show which message you answered; in a room it names the post's author. The quote is sent with your reply and counts in the byte counter. Turn off **Quote the message when replying** in Settings > Messages and chat to send only `@[Name]`.
- **Verified senders**: MCO Advanced (MCMP v3) can sign a channel message with the sender's node key. RTFM-EV checks that signature when the message arrives, using the full keys of known contacts with exactly that name. A green shield means one of those keys signed it; hover it for the key fingerprint. A signature proves which key signed, not who owns a name: two nodes can use the same name. A grey shield with a question mark means the message is signed but could not be confirmed: no known contact of that name has a full key yet, or the signature did not match (a renamed node or a changed message can cause this). Unsigned messages show nothing. The check is made once, on arrival; RTFM-EV never signs what you send.
- **Sender names**: a channel message carries a name and no proof of who sent it. When exactly one of your contacts has that name, the message is tied to that contact, and the **Details** block (open the route of a message) has a **Sender** line saying **by name only**; it says **signed** only for a message signed with the key of that same contact. Chat shows a sender name without characters that cannot be seen or that change the reading direction (zero-width spaces, direction marks), and your blocked names, name patterns and bot lists are compared with the name in that form, so an entry also matches a name written with characters that are not shown, or with other spaces. Entries you saved earlier keep working, and **Unblock** lifts a block however the entry was saved. When a name holds characters that are not shown, the **Sender** line in **Details** writes them out. Names that differ only in how an emoji is written compare as the same (a flag with or without its region, emoji joined or apart, an emoji with or without its colour selector), and so do names that differ only in an invisible joining or non-joining mark, as Persian and Indic names can; blocking one hides the other and unblocking one removes both entries. A name pattern with an emoji or an accent in it also matches the name written the other way; a pattern that is about characters that are not shown, or about a kind of space, is used exactly as written. **Block forwards** and Spam Guard's own lists compare the name as it was sent. A copy of your own channel message that came through no repeater does not count as heard.
- Scope badges show whether a channel message was heard Direct (0 hops), Unscoped (plain flood) or region scoped.

### Message actions

Hover a message for **React**, **Reply** (not on your own messages), **Mark unread from here** (stored on the server, so every browser sees it), **Delete**, and **Retry** for failed direct messages.

- Reactions and replies use the plain text format other MeshCore clients understand. A received reaction shows which message it belongs to.
- **Delete** removes the message from your local history only. Nothing is sent, and other clients keep their copy.
- **Share how this message traveled** (on messages with a path, and as **Share** in the path view) makes an image of the routes the message took to your radio: a map with the sender, the hops and your radio, the message text and up to four figures (routes, hops, straight-line distance, best SNR at your radio). An animation (GIF) that draws the routes hop by hop follows. **Share** opens your device's share sheet, **Copy image** copies the picture; both need HTTPS or localhost. **Download image** and **Download animation** always work. **Hide my position** draws the routes as a diagram instead of on a map, without node names or real directions, and is remembered in this browser; the title, text and figures (including the straight-line distance) stay on the card. Nothing is sent over the radio. With an MCEU theme the image has the look of the EU MeshCore Analyzer: the map fills the whole picture, and the time is in UTC at the top right.
- The same kind of image is behind **Share** on a trace result (each hop with the SNR heard there, the route out and back), on the **Directly heard radar** in My Node (the nodes your radio hears directly), in the Mesh Health header on tabs with a time window (the nodes heard and the packets per hour), in the filter sections of an SNMP node page, in the companion receive filter history, as **Share as image** on the Spam & bots tab (with **Show top sources**, off by default) and next to the host repeater lifetime totals (an image only). **Hide my position** is offered on the message, trace and radar images.

### Translate

**Translate** (the language icon in a message's actions) has a language model translate the message into the language the app is set to. It is there only while the model provider and model under **Settings > Messages and chat** are set and switched on (the same ones that write unread summaries), and not on pictures or reactions.

- One message per click, only when you ask. The translation shows under the original with **Machine translation by** and the model name; it can be wrong, so check what matters. **Hide translation** (the same icon, or the cross) folds it away.
- When the model finds the message already in your language it says **Already in your language**.
- Each answer is kept on the server per message, language and model, so translating it again is instant. A different model gives a new translation. Deleting the message, or data retention, removes it too.
- The text of the message you translate is sent to the model provider you set. By default that is an Ollama server of your own; with a hosted provider the text leaves this computer and may cost money. Nothing goes over the radio, and nothing you send is translated.
- **Could not reach the Ollama server** means the server or model did not answer; check the address and model in Settings and use **Try again**. With another provider the message names the reason, such as a refused key or no credit.

### Mentions

When someone mentions your name in a channel you are not viewing, it appears in the mention ticker (turn it on with **Show mention ticker** in Settings > Radio). Click an entry to jump to the message. Hashtag channels named in messages can be added to the Channel Registry automatically with **Auto-add mentioned channels to registry**.

### MeshDeck

Tools > **MeshDeck** shows columns side by side, each following one thing you pick: a channel, a DM or room, or a word or phrase. Use **Add a column** and choose the type. A keyword column searches every conversation (**The whole mesh**) or one channel you choose, without regard to case; like Message Search it also matches a channel sender's name.

- New messages appear at the top of each column as they arrive. When you have scrolled down in a column, they wait behind an **N new** pill; click it to jump back to the top. When the connection to the server drops and comes back, each column fetches the messages it missed.
- Each card shows the sender, the message with its links and badges (distress, signature), and the hop count, how many times it was heard and the time. In a keyword column across the whole mesh the card also names the conversation. Click a card to open the message in the chat.
- The filter button of a column shows only senders whose name contains some text, and hides spam, duplicates, malformed messages, name pattern matches, bots or unscoped channel messages. A new column starts with the hide filters you use in the chat.
- Move a column by dragging its header, or with **Move left** and **Move right** in its **...** menu, where **Remove column** is too. **Sort columns** (the arrows next to **Add a column**) puts them in order by name, by type or by latest message.
- The same **...** menu sets the order of the cards: **Newest first**, **Oldest first** (new messages come in at the bottom), **Most heard first** or **Fewest hops first** (new messages take their place straight away).
- The columns are stored on the server, so they are the same in every browser and on every device.
- On a phone, MeshDeck shows one column at a time; pick it in the switcher at the top.

MeshDeck only reads: it has no message box and sends nothing over the radio.

### Dashboards

Tools > **Dashboards** holds pages you build yourself from cards. Each dashboard you make is listed under **Dashboards** in the sidebar. Dashboards are stored on the server, so everyone who opens this install sees the same ones.

- **New dashboard** asks for a name (type it and press Enter, or **Create**) and opens the empty dashboard. **Change order** sets the order of the list and of the sidebar rows.
- Press **Edit** on a dashboard. **Add card** opens the catalog, grouped by kind; a new card goes at the bottom. Drag a card by its title bar and resize it from its bottom-right corner. **Done** saves, **Cancel** throws the changes away.
- Every card in edit mode also has buttons, so a keyboard or a touch screen can do the same: **Move up**, **Move down**, **Move left**, **Move right**, **Make wider**, **Make narrower**, **Make taller**, **Make shorter**, settings (when the card has any) and **Remove**.
- The cards: **Note** (your own text; write it in the card settings), **Battery (own radio)** (the latest battery voltage of the connected radio) and, under **My Node**, every section and chart of the My Node page as its own card. The app cards and the entity cards are described below.
- A chart card from My Node follows the dashboard time range, or its own: open its settings in edit mode and pick **Own time range**. The card then shows that range next to its title.
- Cards that have nothing to show (for example **Receive errors** on a radio that does not count them) are left out outside edit mode, and the cards next to them close the gap. In edit mode they show "No data yet" so you can still place them.
- When there is more than one radio, a **Radio** picker next to the time range chooses whose battery, noise floor and airtime the cards show (see My Node). The refresh button loads every card's data again.
- **Entity cards** (**Value**, **Gauge**, **Graph**, **Status**) show one metric of one node, or of your own radio. In the card settings pick the node (search by name or the start of its key, or choose **Own radio**), then the **Metric**, and optionally a **Label**. The metric list holds what is stored for that node: LPP sensors from contact telemetry (per channel), repeater telemetry (battery, noise floor, packet counts and more; repeaters only), SNMP values, **Last heard**, **Node watch alerts** and, for repeaters and room servers, the SNR and RSSI of packets they relayed to you. For your own radio: battery, noise floor, TX and RX airtime, RX errors and packets per hour. With more than one radio, battery, noise floor, airtime and RX errors follow the dashboard's **Radio** picker; packets per hour is always of the default radio.
  - **Value** shows the newest reading with its unit and age. **Gauge** shows it on a scale (your **Minimum** and **Maximum**, else the usual range of the metric) and turns amber outside **Warn below** and **Warn above**. **Graph** draws the metric over the dashboard's time range, or over its own **Time range**. **Status** says **OK**, **Warning** (outside the thresholds) or **Stale** (the newest reading is older than **Stale after**; for Last heard only the age counts).
  - Entity cards only read what RTFM-EV has already stored: they never ask a node for telemetry and never poll SNMP. When nothing is stored the card says so and links to where collection is switched on: the node's info page (tracked telemetry, Node watch), the node's SNMP page, or the sensor (telemetry push).
  - A card stores the node's public key and its name. Imported on an install that does not know that key, the card shows **Node not known on this install** with the name; pick a node in the card settings, where the search starts with that name.
- The time range at the top belongs to the dashboard and is saved with it, for cards that show data over time.
- The **...** menu has **Rename**, **Duplicate**, **Export file** (a `.json` file), **Copy code** (an `RTFMDASH1:` text code to paste elsewhere) and **Delete**. The built-in **My Node** dashboard has **Reset to default** instead of Rename and Delete.
- **Import** on the Dashboards page takes such a file or code and adds it as a new dashboard. It shows the name and number of cards first. A file from a newer RTFM-EV version is refused with a message; cards this version does not know are kept, shown as "not supported by this version", and exported again unchanged. Channel keys are never part of an export.
- On a phone the cards stack in one column, top to bottom and left to right as on the desktop. In edit mode there you can change the order and the height of cards; the full layout is edited on a wider screen.

#### App cards

These cards show views from elsewhere in the app. Each has settings (the gear in edit mode).

- **Packet types**, **Request volume** and **Spam & bots trend**: the charts from Mesh Health. They follow the dashboard's time range, or a range of their own set in the card settings. Packet types can split by type, route or hash size, as lines or stacked; the spam trend shows counts or shares.
- **SNMP values**: the newest stored SNMP poll of one node you pick, as a list or as the wide dashboard layout of the SNMP page. It only reads stored polls; use the SNMP page to poll now.
- **Map**: a small map centred on your own radio or on a node you pick, with a zoom level you choose.
- **Channel feed**: the messages of one channel, as in a Mesh Deck column, kept up to date. Choose which kinds of messages to hide (spam, duplicates and so on). An export keeps only the channel's name: after an import, a hashtag channel is found again by its name when it exists on that install, and a private channel has to be picked again in the card settings.
- **Node watch**: the nodes you watch and their open alerts, nodes with alerts first. A setting shows only nodes with alerts.

A card about one node remembers the node's key and name. If an imported card names a node this install does not know, it says "Node not known on this install" with the name it had; pick a node in the card settings.

Dashboards only read data: nothing on them is sent over the radio. The one exception is the **Radio command line** card, which runs commands on your own radio, as on the My Node page.

### Distress alerts

RTFM-EV raises an alarm when a received message is an emergency call. It only listens: it never sends an SOS, acknowledges one on air or passes one on.

- **MECP** messages (`MECP/<severity>/<codes> [text]`, as sent by mesh-client and other MECP apps): **MAYDAY** (0) and **URGENT** (1) raise an alarm. **SAFETY** (2), **ROUTINE** (3) and drills (code `D01` or `D02`) only get a marker in chat. A message over 200 bytes or in another form is not MECP.
- **FieldMesh** `!SOS` messages raise an alarm only in a channel whose name contains "sos"; in other channels they stay normal messages.
- A **keyword** at the start of a message (MCLite style, default `SOS`, any case) is off until you turn it on, because it also matches normal chat.

An alarm shows a red banner above the chat with the sender, the channel, the codes as sent and the text, with **Open message**, **Show on map** (when the message has a position), **Acknowledge** and **Acknowledge all**. The message gets a red marker in chat. The browser plays a siren, Web Push sends a notification that stays on screen, and the desktop buddy says it. An alarm plays and pushes even for muted conversations, for conversations without push and in quiet hours, and Spam Guard and the hide filters do not stop it. Your own block list does: a blocked sender raises no alert. More than three alarms from one sender in 10 minutes, more than five from anyone in a minute or more than 20 in an hour are kept in the banner without siren or push, because names can be faked. When the hourly limit is reached, one push says that further alarms are silent, and the banner lists the alarms it kept under **Kept without siren or push**. **Acknowledge** lifts the hourly limit at once, also over a restart of the server; otherwise it ends an hour after the alarms that used it up. The limits per sender and per minute are not lifted. When held alarms follow one that sounded, the banner keeps the newest one that sounded in front. A direct message from a contact you marked favorite or wrote to yourself is never held by the hourly limit; a post in a room is not such a message, also when the room is a favorite. "Wrote to" here and for the places on the radio means a direct message sent from this app. For messages from before this was recorded, only the ones the contact confirmed count; such a contact counts again once you write to it. Acknowledging is local and nothing is sent.

Switch the formats, the keyword and Web Push for alarms under **Settings > Notifications and sound > Distress alerts** (these apply to every browser), together with this browser's siren, its volume and **Test siren**.

### Sharing location and contacts

- The location button (pin icon) in the chat header inserts your radio location, the location of this node, or a spot you pick on a map.
- A contact tag in a message shows as a chip with **Add contact**. **Copy share tag** in a contact's info copies a tag you can paste.
- Under **Chat parsing** in Settings > Messages and chat you can turn on clickable links, link previews, public key detection and coordinate detection. With link previews on, a link shows **Show preview** and nothing is fetched until you press it; the server then fetches the linked page and its picture, so your browser does not contact the site. **Always for** a site lets its previews load by themselves in this browser; the list is under the setting, where you can take a site off again.

### Per-conversation options

The bell in the chat header opens notification settings: alerts while the tab is open, Web Push alerts when the browser is closed (needs HTTPS), muting the sounds of this chat, and **Mute channel**. **Filter messages** hides messages by hop size. Other header controls include the favorite toggle, a region override, Path Discovery and Direct Trace.

At the bottom of a channel's info panel, **Send channel data (developers)** floods a binary datagram to the channel: a data type in hex (0001-FFFF; FF00-FFFF are free for testing) and up to 165 bytes of hex payload. It goes on air at once and is not stored.

<!-- id: contacts-nodes -->

## Contacts and nodes

### Contact info

Click an avatar or name to open a contact's info. On desktop it is a full page in three columns (Identity & actions, Your data & telemetry, Network & activity). On a phone it opens as a side sheet. It shows, among other things:

- Type, public key, last heard, distance, hops and route. **Hop width** shows the width of the route to the contact and of the contact's own adverts; when the two differ it names both (a direct route has no hops, so only the adverts count there). It gets a warning sign when the adverts use fewer bytes per hop than your radio, also when the route is as wide as yours. The route width alone never warns.
- **Message routes (scored):** the routes your direct messages used, ranked by delivery and speed. Display only.
- **Positions** over time, **Recent Advert Paths**, and the nearest repeaters by hops and by distance. The lists of positions, TEAM beacons and tracker fixes have a **Newest first / Oldest first** switch.
- **Loops (48 h):** stored packets whose path passed this node twice in the last 48 hours, by kind, with the most recent ones (see **Loops** under Mesh Health). Repeaters always show it; other contacts only when a loop points at them.
- **Scope audit (48 h):** on repeaters, the regions it declares next to the regions heard from it in the last 48 hours (see **Scope audit** under Mesh Health). **No list** means no region answer from it is stored yet.
- **Also Known As** when a contact has used several names.
- Notes, owner info, a manual fallback location, a battery chemistry override and a power source override (Auto detects it from the name), all saved on the server.
- **Node watch:** watch this node for silence, a low battery or a weaker signal (see **Node watch** below).
- **Radio residency:** Auto, Pin (always keep on the radio) or App only (never put on the radio). With Auto, favorites go first; then people you wrote a direct message to; then people who only wrote to you, who get at most half of the places that are left; then contacts heard by advert. In the last two groups contacts first heard more than 30 days ago and heard again in the last 30 days go first, then the others known for more than a day, then new ones. Contacts first heard in the last day, and contacts the radio holds that this server has not heard yet, share at most a quarter of the places after the favorites. A place nobody else needs still goes to them.
- **Telemetry sharing:** what your radio shares when this contact asks for telemetry.
- **Contact link:** show or copy a `meshcore://` link.
- **Resolve name from analyzer** for contacts known only by public key. Only that key is sent to the site.
- Look-up links for configured analyzers, **Triangulate**, and blocking the key or name. The chat header of a contact has the same look-up as an icon, and the packet detail view has **Look up sender on** a site when the packet resolved to a full sender key. A blocked contact says so at the top of Contact info, with **Unblock**.

Favorite contacts stay loaded on the radio so it can acknowledge their direct messages.

### Contact Manager

**Library > Contact Manager** lists every contact the app knows in one table: name, type, public key (shortened, with a copy button), last heard, first heard, hops (**Flood** when there is no stored route), on radio (with **Pinned** or **App only**), favorite, blocked and groups. Search by name, local name or key, filter by type, state and group, and click a column heading to sort; click it again to reverse. On a phone the rows become cards with a **Sort by** menu. A name opens Contact info.

Blocked contacts are left out of the sidebar, chat list and map, but stay in this table. **Blocked (number)** above the table shows only them, with what blocks each one (its key, its name or both) and **Unblock**. Unblocking a name also unblocks everyone else who uses that name. Blocked names and keys that belong to no contact are listed under **Blocked and cleanup**; the blocked view links there. **Edit groups** renames or deletes contact groups. You do not have to remember where it is: while a contact is blocked, the **Contacts** section of the sidebar has a **Blocked (number)** row that opens this view (also on the collapsed sidebar, in the phone menu and in the chat list column; it is hidden when you hide the Contacts section). In the search box of **Ctrl+K** (**Cmd+K** on a Mac) a blocked contact is marked **Blocked**, and typing "blocked" offers the view. A blocked contact's chat, and a blocked repeater's page, say so at the top, with **Unblock**.

Tick contacts (the box in the heading row selects everything shown) to act on all of them at once: **Favorite**, **Unfavorite**, **Block**, **Unblock**, **Add to group...**, **Remove from group...**, **Radio residency...** (Auto, Pinned, App only) and **Delete** (with the same choice as the single delete: the contact only, or everything about the node). Favorite, radio residency, block and delete ask first. Favorites are also loaded onto the radio's contact list, App only takes contacts off it at the next sync, and delete removes contacts that are on the radio from it too; these are changes on your own radio, nothing is sent over the air. A long run shows its progress, and contacts that failed are listed with the reason. To tick a whole run of contacts, tick one and Shift-click another: everything between them follows.

**CSV** and **JSON** export the ticked contacts, or everything the filters show when none are ticked: the table's fields plus local name, notes, owner, owner key, positions and power source. Contacts only hold public keys, so nothing secret is in the file. In the CSV, a text that a spreadsheet could read as a formula starts with an apostrophe.

**Add contact** and **Import link** open the New message dialog on its contact tabs. **Blocked and cleanup** has the blocked keys and names with **Unblock**, the bulk delete by date and **Resolve unnamed contacts**.

### Local names

Give a contact a name of your own with the pencil on its row or next to the name in Contact info. It is shown across the app (sidebar, chat, Contact info, Node Map, search, notifications), the name the node advertises is shown under it as "Advertises as ..." and stays searchable, and adverts never change it. **Use advertised name** removes it. A local name never goes over the air: clicking a sender and replying in a DM mention the advertised name.

### Node watch

Node watch tells you when a node you care about goes quiet, runs low on battery or is heard with a weaker signal. It only looks at data RTFM-EV has already heard and stored: it never pings, traces or asks a node for its status or telemetry.

- Turn it on per node with **Watch this node** in the **Node watch** card on the contact page. Any contact can be watched. Nothing is watched by default, favourites neither. You can also add a node, and edit or stop a watch, on the **Watches** page (Monitor).
- **Not heard for**: the node has not been heard (an advert, a message or a packet it relayed to us) for this many hours. The default is 24 hours for repeaters and room servers and 72 hours for other types. Time while the radio was disconnected or the server was off does not count. When the node is heard again you get a note that it is back.
- **Battery at or under**: the newest stored battery reading (repeater or contact telemetry, or an SNMP poll used as telemetry) is at or under the percent or the voltage, by default 20% or 3.5 V. Leave a field empty to not use it. The percent follows the node's battery chemistry. Readings older than 7 days are not judged. The alert ends once the battery is 5 points and 0.1 V above the thresholds.
- **SNR drop**: the median SNR of the packets this node relayed to us in the last 24 hours is the set number of dB (default 6) under the median of the 7 days before. Both periods need at least the set number of receptions (default 20). Only for repeaters and room servers whose prefix no other known repeater shares. The alert ends once the drop is 2 dB smaller than the threshold.

The server checks every 5 minutes, also when no browser is open. A condition alerts once and stays open until it ends; the same condition raised again within 6 hours is stored without push or buddy line. Alerts go to Web Push (switch it under **Settings > Notifications and sound > Node watch**; the text is in the language of the browser that last opened the app) and to the desktop buddy (**Watched nodes and routes** under **Tell me about**). The **Watches** page lists the watched nodes with their state and the recent alerts.

### Routing override

Click the route label next to a contact's name (for example the hop count or "flood") to open **Routing Override**. You can force flood, force direct, or enter an explicit path of comma-separated 1, 2 or 3 byte hop IDs. Clear the override to go back to the learned route. The last retry of an unacknowledged direct message is always sent as flood.

The radio can replace your override with a new route when the contact returns a path. On the contact page, under **Routing**:

- **Keep this route** writes the override back to the radio when that happened, and after the flood retry of a direct message. It needs a routing override, and works at most once a minute per contact, only while the radio is connected and has the contact in its table. Nothing is transmitted. Clearing the override turns it off.
- The lines below it show when the radio replaced the route, when it was written back, and where the route came from: set by you, a reply from this contact, a path discovery, or unknown when that was not recorded.
- **Forget route** clears the route on the radio, your override and the learned route. The next message goes by flood, and the reply teaches a new route. This is not the same as forcing flood, which stays on. The radio must be connected.

### Repeaters

Opening a repeater shows a login form: log in with the password or as a guest. The dashboard then has panes for Node Info, Telemetry, Radio Settings (with advert intervals), LPP Sensors, Neighbors, ACL, Regions and Owner Info, plus Actions (Zero Hop Advert, Flood Advert, Sync Clock, Reboot), a Console with CLI access, telemetry history and a History pane that shows what changed between stored snapshots. While you type in the Console, matching commands are listed with their parameters and a one-line description (in English): stock MeshCore ones, and those of the DMC firmware, marked "(DMC)" or "(DMC observer)": Tab completes the first one, the arrow keys and Enter pick another, Escape hides the list. A suggestion only fills the input; nothing is sent until you press Send. Commands marked "serial only" do not work over the radio. The Console sends a line exactly as typed, leading spaces and an empty line included, which the firmware's `region load` needs; a line that starts with a space gets no suggestions. **Load All** fetches every pane one after another. The sensor buttons in the telemetry history (such as Voltage Ch1) also plot what the repeater sent through **Live telemetry push** (firmware 1.19 or newer) and separate LPP sensor fetches; Voltage, Noise Floor, Packets and the other status buttons only plot status snapshots.

After a confirmed login the dashboard stays open when you reload the page in the same tab. The app remembers only that this tab logged in with the connected radio, not the password. The panes start empty and nothing is sent until you ask. If the repeater no longer answers, press **Log in again** to get the login form back. A login that was not confirmed, another radio or a new tab starts at the form. Sensor dashboards work the same way; room servers still ask you to log in after a reload.

The Settings Editor changes one repeater setting at a time: you edit, confirm the exact CLI command, it is sent over RF, and the value is read back to check it. Changing frequency, bandwidth, spreading factor or coding rate requires typing the repeater name first, because a wrong value can take it off the air. The Observer firmware group (SNMP agent on/off) only works on DMC observer and agessaman observer firmware: use its own Read button first, and reboot the repeater after a change.

Repeaters and room servers on observer firmware can also be read over your network. On the contact page, the **SNMP (LAN)** card takes the node's IP address, port and community; **Poll now** then shows radio, MQTT, memory and WiFi values without using RF. SNMP must be on on the node (Observer firmware group in the Settings Editor, then reboot) and the server must be able to reach it over UDP. Turn on **Poll on a schedule** to have the server poll the node every few minutes and keep the results; the card then shows a history chart for the value and range you pick. If the Home Assistant integration tracks the repeater, the values also appear there as SNMP sensors. **Ask node for its address** sends one command over RF to look up the IP and needs an admin login. The **SNMP** page under Tools shows all nodes with SNMP set up side by side.

Companions on meshcomod firmware have the same card. Turn the agent on with `set snmp on` in the companion's command line, look up its address with `get wifi.ip`, and type that IP address or hostname into the card: a companion cannot be asked for it over RF. Its page also shows the connected clients, contacts and channels and what its receive filter kept from you. Your own connected radio is a companion contact too, so it can be added the same way.

### Room servers

Room servers also have a password or guest login, with telemetry, ACL, sensor data, a CLI console and a history of ACL changes.

A room server sends you the posts that are newer than what your radio already received. **Sync Now** logs in again to ask for those. If posts are still missing (for example after the radio restarted, or after many messages arrived at once), open **Show Tools** and use **Resync history**. It makes the room server send every post it still holds again, up to 32. Posts you already have are not duplicated, and your own posts are not sent back. It takes a second click to confirm, because it uses the airtime of all those posts; the posts arrive over the next minutes.

When a room server's clock jumps back (often after a reboot without a clock sync), its new posts count as older than what you already have, so nothing new arrives. The room's conversation and contact page then show **This room's clock went back**: it appears when the newest advert from the room, heard after your last post from it, carries a time more than 5 minutes before that post. Nothing is sent to find this out, so it needs such an advert first. The notice has **Resync history** (same second click) and **Dismiss**, which hides it for that room until your newest post from it changes. The app never resyncs by itself. The notice goes away when the room's clock is past that post again, or after a confirmed resync. If the server restarts before the room has sent a new post, the notice can come back.

### Telemetry

- On a non-repeater contact, **Request** fetches its sensor readings on demand, with history charts.
- **Settings > Contacts and channels** lets you track repeaters and up to 8 other contacts for scheduled collection. To limit mesh traffic, all tracking shares a cap of 24 checks per day, so more tracked nodes means a longer interval.

### Node clocks

Every advert carries the time of the node that sent it. The contact info shows it as **Clock**: **In sync** (within 2 minutes of this server), or how far the node runs ahead or behind. A node that never had its clock set reads years behind. Nothing is sent to measure this; the value is as old as the last advert heard, and only adverts heard since this version was installed count.

An advert only counts when its time is newer than the newest advert already taken from that node, as the firmware does. An older one changes nothing: not the name, type, position, last heard or paths. A node whose clock was set back (for example after a restart) is therefore left out until its clock passes the stored time. The contact info then shows **Adverts from this node are being left out** with both times. **Accept its adverts again** forgets the stored time, so the next advert is taken. Nothing is sent for it. A stored time more than a day ahead of this server's clock (a node whose clock ran ahead and was corrected) is put right by itself: the next advert of that node with a time within a day of this server's clock is taken, as long as the nodes heard lately carry about the same time as this server.

For a tracked repeater, the telemetry history pane has **Set this repeater's clock when it runs behind**. With it on, each telemetry collection that reaches the repeater checks its newest advert, and sends one time command over the radio when the clock is more than 2 minutes behind. Two safeguards apply. The command is sent at most once per new advert, and only when most nodes heard in the last day (at least 5) agree with this server's clock, so a wrong server clock is not pushed into repeaters. Only nodes this server has known for longer than a day count in that check; on a new install it therefore says nothing on the first day. The repeater firmware never sets a clock back: a repeater that runs ahead is left alone and only noted in the server log. Your radio needs admin permission on the repeater (log in once with the admin password).

### Paths

- **Path Discovery** (chat header) sends a routed probe and shows the forward and return paths, and stores the learned route.
- **Direct Trace** sends a trace to a contact and shows the SNR out and back.
- Both transmit over RF and need the contact's full key.

<!-- id: map -->

## Map

Open **Node Map** from Tools. It shows nodes with an advertised or manual location. Opening the map from a contact, the Mesh Health map button or a `#map/focus/...` link centers on that node.

### Controls

At the top of the map is the **search box**, with the filters that are set shown under it as chips: **x** on a chip resets that filter, **Reset all** resets them all, and a click on the chip opens **Filters**. On the left are four buttons: **Layers**, **Filters** (with the number of active filters), **Map settings** and **Tools**, and at the bottom left **Legend**. On a short window the buttons continue in a second column. On the right are zoom in and out, the compass (resets north and tilt), **3D view** (tilt and rotate the map) and **Home** (the home point from Settings > Map and location, else all nodes). On a desktop a panel opens next to the buttons and closes with its close button, Escape or a click on the map; panning the map keeps it open.

The address of the map page holds the view (centre, zoom, rotation, tilt), the base map, the time window and the hidden roles, so a reload opens the same map and the address can be bookmarked. **Copy map link** in **Tools** copies that address with the layers that are on, to send to someone who uses this install; it holds the map position, so leave it out where your position should stay private. A link's settings are used for that visit and do not replace your own saved choices until you change something. The other map settings stay in this browser.

On a phone or tablet the panels open from a bar at the bottom of the map as a sheet over half the screen, so the map stays visible and usable above it. Drag the handle up (or press it) for a taller sheet, down to make it smaller or close it. Search is the magnifier at the top left, **Tools** the wrench at the top right; zooming is done with two fingers, and the legend is at the end of the **Layers** sheet.

- **Layers:** basemap (**Auto**, the default, is Nova dark on a dark theme and OpenFreeMap Positron on a light one; or pick Nova dark, OpenFreeMap, OpenStreetMap, OpenTopoMap or an Esri layer), labels (off, name or ID tag), and one switch per layer (see below). The (i) button shows what a layer does; the arrow opens its own settings, such as **Trails**. Folded settings stay folded. The small maps elsewhere in the app (contact info, paths, traces, dashboard cards) use the base map chosen here and have no Layers button of their own.
- **Filters:** **Time window** (a preset or custom time range; nodes, shared locations, beacons, trackers, relay signal and links show what was heard in it), **Heard by server** (all, hide never-heard, or only never-heard), **Node roles**, **Power source** (the override set on the contact, else the power icon in the node name: ⚡/🔌 mains, 🔋 battery, ☀️/🌞/🔆 or the word "solar" for solar, both for solar + battery, no icon is Unknown; nodes named "DTIS | ..." are solar + battery), **Hops** (only nodes whose latest heard advert came within a maximum number of hops, Direct = heard by your radio itself; nodes without a heard advert are hidden while a limit is set, and guessed locations follow it too), **Discover nodes** (only nodes heard in live packets since you turned it on; works while **Visualize packets** is on, transmits nothing) and **Hide nodes reporting wrong location** (at 0,0 or more than 300 km from the nearest node that heard them). **Reset all** in the panel header resets every filter.
- **Map settings:** node size, equal node sizes, neon nodes and a color per node role; packet arc width and trail fade-out; link line width; **3D buildings in 3D view** (buildings are drawn while the 3D view is on, from zoom 12); and the screensaver.
- **Tools:** **Line of sight**, **Reach forecast**, **Copy map link**, **Export GPX** (the nodes currently shown, as waypoints) and **Fullscreen**.
- **Legend:** node types and recency, packet types and signal while packets are shown, and a row for each other layer that is on (links, battery badges, relay rings, guessed locations, shared locations, beacons, trackers, analyzer nodes, antenna masts).
- **Search:** type part of a name or the start of a key and press Enter. Every node with a location is searched, also the ones a filter hides. With one match the map flies to it; with several you get a list (up to 8) to pick from; with none it says so. A node that a filter hides is listed as **Hidden by a filter, show anyway**: pick it to show it on the map until you pick another node.

The **layers** are off until you turn them on, and are remembered per browser (all map settings of a browser are kept together; settings saved by an older version are taken over the first time the map opens):

- **Visualize packets** (see below).
- **Links** between nodes, from liveness, advert paths or all traffic, with a confidence level and a maximum distance. Advert-path and traffic links follow the map's time window; to give them their own window, untick **Same as the map's time window** in the Links settings. A chip **Links: ...** then shows on the map, and its **x** puts links back on the map's window. Click a link and then **Details** for its traffic and signal history.
- **Telemetry (battery/temp)**.
- **Shared locations:** pins for locations sent in chat. Click one for who shared it and **Open in chat**.
- **Beacons:** positions, waypoints and routes sent by MeshCore TEAM and signalk-meshcore in channels you follow. Each sender's newest position is a pin with an icon for the kind of sender (boat, autonomous radio or person), and waypoints carry their TEAM type icon; switch on **Trails** to draw its track over the time window. Click a pin for batteries, status and **Open in chat**. A contact that sent such beacons also gets a **Beacon history** section in its contact info.
- **Sending in TEAM format:** in a private channel, **Share location > Pick on map** can insert a MeshCore TEAM waypoint instead of a location marker. **Settings > Integrations > MeshCore TEAM beacon** can send this radio's position as a TEAM beacon on one private channel at a set interval. It is off by default and transmits on the radio each time. To give a boat its own map icon, set **Vessel type** in its contact info.
- **Trackers:** ATAK users who use the ATAK plugin for MeshCore (TAK-MESHCORE) and MeshCore SAR fast-GPS beacons. ATAK users show in their team colour; switch on **Trails** for their tracks, and map objects they share appear as purple dots. For ATAK, add the channel `ATAK_DATA` with key `A3741E6A529CCF31D04B89FE1763B82D` first; if the ATAK users set an encryption passphrase in the plugin, their traffic cannot be read, and the Trackers section says how many there were. Their GeoChat lines appear in that channel. MeshCore SAR `S:` markers show as location cards in chat and on **Shared locations**. A contact that sent SAR beacons gets a **MeshCore SAR positions** section in its contact info.
- **Companion bridge:** the MeshCore app can connect to RTFM-EV over TCP as if it were your radio: it sees your contacts, channels and new messages and RTFM-EV carries out its commands: messages, adverts, logins, telemetry, CLI, contact and channel changes (they change RTFM-EV's lists too), radio settings, key export and import, reboot and factory reset. There is no password, so only use it on a trusted network. It is switched on by the server's administrator (an environment variable, see README_ADVANCED); **Settings > Integrations > Companion bridge** shows whether it runs and which apps are connected.
- **TAK Stream:** the server can also feed ATAK / WinTAK with your nodes and trackers. It is switched on by the server's administrator (an environment variable, see README_ADVANCED); **Settings > Integrations > TAK Stream** shows whether it runs.
- **Trackers sent without a key:** the older MeshCoreNG Location packets carry no key, so nothing says who sent one. They are left off the map until you switch on **Settings > Map > Trackers sent without a key > Show MeshCoreNG Location packets as trackers**. It is off after an update too. When it is on, such a tracker is an open ring whose name ends in a question mark, its popup says **Sent without a key: the sender is not verified**, and it is never passed on to the TAK Stream. It is a tracker of its own, also under a node id that a tracker on a channel uses. Switching it off takes the stored ones off the map again.
- **Guessed locations:** estimated positions for nodes without a location, placed near the located repeater(s) in their advert paths or, when heard direct, near your own radio; shown as hollow markers at every zoom, labelled per the map's Labels setting. They always use nodes heard in the last 24 hours, not the time window. Never saved or sent.
- **Relay signal:** rings around relays that passed flooded packets to your radio, colored by average SNR.

**Analyzer nodes** shows nodes from an external node directory. The directory is only filled when **External analyzer node overlay** is turned on and synced in Settings > Map and location. **Node source** picks where it comes from:

- **MeshCore map (default):** every node on map.meshcore.io, worldwide. It is large: about 20 MB to download and 60 MB unpacked each sync, and the server needs several hundred MB of memory while it imports.
- **Analyzer (custom URL):** the node list of a MeshCore Analyzer. Fill in **Analyzer node list URL** (usually the analyzer's address ending in `/api/nodes`).

The line under the settings says where the cached nodes came from. Changing the source does not change the cache until the next sync (**Sync now**, or the auto-sync interval). **Reset to default** goes back to the MeshCore map.

### Controls in the MCEU themes

With **MCEU Light** or **MCEU Dark** the same controls sit elsewhere. A row of **chips** runs along the top of the map: first the round **search** button, then **Nodes**, **Links**, **Live packets** and **Relay signal**, a divider, and the other layers. **Positions** stands for shared locations, beacons and trackers together. A click on a chip switches the layer on (coloured, with a tick) or off. The arrow in the chip opens its **card** with the options, a legend and, when filters are on, their number with **Clear**. Close the card with Escape, a second click on the arrow or a click on the map. When the row is wider than the map, drag it sideways or use the arrows at its ends.

- **Nodes** holds everything from **Filters**, plus telemetry labels, guessed locations and analyzer nodes. Switching **Nodes** off hides all node roles, switching it on brings back the roles you had. The number on the chip is the number of active filters.
- The round **gear** at the end of the row opens the map settings: base map, labels, node size and colors, line widths, 3D buildings, screensaver and the full **Legend**.
- The buttons at the bottom right are **Share map** (copy the map link, export GPX), the compass (only while the map is turned), **3D view**, **Home view**, **Fullscreen** and zoom. On a phone the zoom buttons are left out.
- On a phone there is no bar at the bottom: the cards open over the map under the row.
- The ring around a node has the analyzer's color for its type, in a light and a dark set, with its own grey for unknown nodes, which the legend lists as **Unknown**. The fill still shows how recently it was heard. A color you picked and a colorblind mode go first.
- A click on a node opens a **sheet** at the bottom left instead of a popup at the node, on a phone along the bottom of the map. Folded it is one row: the color of the node type, the name, when it was heard, **Details** and close. Click the row to open it: it then shows the same facts and buttons as the popup in the other themes, with **Open conversation** for a repeater or sensor. The map remembers whether you left it open or folded. Click another node to switch to it; Escape, the cross or a click on the empty map closes the sheet. Links, shared locations and the other markers keep their popup.

Your choices are the same ones the other themes use, so a layer or filter stays set when you change theme.

### Visualize packets

Turn on **Visualize packets** to watch packets travel across the map as animated arcs and pulses. Each packet type has the color it has in the charts, listed in the **Legend**; a color that would be hard to see on the basemap is shown in another shade. A playback bar lets you play, pause, change speed, seek and return to live. Its settings in **Layers** tune pulses, glow, smoothing and the **Geiger sound**; arc width and trail fade-out are in **Map settings**. On a phone the bar takes two rows. **Discover nodes** in **Filters** shows only nodes heard in live packets since you turned it on; it transmits nothing. The line of a packet has a gap at a repeater whose place is unknown. Other direct packets than a local advert, and traces, are left out: they carry the route they still have to go, not the one they took.

### Start view and popups

**Settings > Map and location** sets where the map opens: fit all nodes, a fixed home location and zoom, or your last position. Click a node for details, telemetry, a link to open the conversation, and buttons for **Message** (or **Open room**), **Details** and **Message owner**. **More** holds **Line of sight from here**, **Reach forecast from here** (opens Reach forecast with this node as the site), **Orbit** and **Flyover** (the screensaver, starting from this node) and **Triangulate**.

### Line of sight

**Line of sight** (in **Tools** on the map) shows whether two points can see each other over the terrain. Click the map or a node for point **A**, then for point **B**. Drag a pin to move it; a third click starts over. **Line of sight from here** (under **More** in a node popup) starts with that node as A. The same view opens from a contact's info (**Line of sight to me**, from your radio's position to the contact) and from the route in a message's path view (**Line of sight** on a hop, from the node before it).

Set the antenna height above ground at each end (2 m by default) and the frequency (your radio's by default). The chart shows the ground with the earth bulge added (k = 4/3), the straight line between the antennas, the first Fresnel zone and its 60 % line. The verdict is **Clear** when at least 60 % of the first Fresnel zone is free along the whole path, **Fresnel zone obstructed** when the line itself is free but less than 60 % of the zone is, and **Blocked** when the ground rises above the line. It names the worst point with its distance from A and how far the ground is above or below the line, and shows the distance and the free-space path loss. A path shorter than four elevation pixels of the source in use (about 93 m with the worldwide terrain, a few metres with AHN), or than ten radio wavelengths (about 3.4 m at 869 MHz), shows **Too short to check** instead of a verdict: the terrain data and the Fresnel formulas say nothing at that scale. **Share** (in the map tool's panel and in the line of sight window that opens from a contact or a hop) makes a picture of the result: both ends, the verdict, the distance, the free-space path loss, the antenna heights and frequency, the chart with its legend and the notes under it. **Hide my position** leaves the coordinates out and keeps the node names.

Limits: the elevation is bare ground from a digital elevation model, read at about 24 m per pixel in the Netherlands (coarser for long paths), without buildings or trees, so a clear result is no promise of a working link. Node positions are as advertised. The elevation tiles come from the internet (AWS Open Data terrain tiles, the same source as the Wardrive 3D view), so that host sees the area you check. Nothing is sent over the radio.

**Settings > Map and location > Line of sight elevation** picks another source: **AHN ground** (bare ground at 0.5 m, Netherlands), **AHN surface** (0.5 m with buildings and trees), **AHN ground + 3D BAG buildings** (bare ground plus each building the path crosses, at its highest roof point; no trees) or **Own tile server** (an XYZ URL with {z}, {x} and {y}, terrarium or Mapbox Terrain-RGB, up to the zoom you set; the server must allow CORS). AHN comes from PDOK and 3D BAG from 3dbag.nl; your browser fetches them, so those hosts see the area you check. Abroad and on water AHN has no data: those points use the worldwide terrain, and the notes under the chart say how many. With AHN the antenna heights count from the bare ground at each node; with the surface model or 3D BAG the node's own building counts as an obstacle, so enter the real antenna height above the ground.

### Reach forecast

**Reach forecast** (in **Tools** on the map, next to Line of sight) shows where a node placed at one site could be heard, as a map overlay. Click the map or a node to place the site, find a node by name, use **My radio**, or type coordinates (latitude, longitude). Drag the pin to move it. It and Line of sight switch each other off. A contact's info page with a known position has **Reach forecast from here** under its location; it opens the Node Map in a new tab with the forecast on that position.

Set the **site antenna above ground** and the **receiver above ground** (every spot is checked at that height), the radio settings (your radio's by default; **Preset** fills them from the preset list), **TX power**, the antenna gains (0 dBi by default, so the forecast does not flatter: enter your own antennas) and cable losses, and the **radius** (5, 10, 25 or 50 km). The panel shows the ground height at the site.

For every spot within the radius the tool reads the terrain on the line from the site, lowers it for the curve of the earth (k = 4/3), and adds the free-space loss and the loss of bending over the terrain (one equivalent knife edge, ITU-R P.526). The result is compared with what your settings can still decode: about -130 dBm at SF8 and 62.5 kHz. The difference is the margin, drawn in three bands: **Good** (10 dB and up), **Fair** (5 to 10 dB) and **Weak** (0 to 5 dB); out of reach is not drawn. A quick preview appears first and is then refined; **Cancel** stops a run. Changing power, gains, cable loss, spreading factor or bandwidth only recolours the map; changing the site, a height, the frequency or the radius computes again. Coding rate does not change the forecast.

Below the legend: how much of the area is in reach, the farthest point in reach, and the known nodes inside the radius with their margin. **Saved studies** keeps the settings (not the map) under a name in this browser; **Load** and **Delete** are next to each. **Share as image** makes a picture with the bands, the legend and the settings; with **Hide my position** it has no base map, no coordinates and no site name.

**How good is this forecast here** compares the forecast with what this app has measured, when the site is on a known node (picked from a node, or **My radio**): the direct links of that node with a measured RSSI to a located node inside the radius, and, with the Wardrive plugin on, Wardrive receptions heard straight from that node (averaged per forecast cell), both from the last 30 days. It shows how many links or places were compared, the forecast minus the measured level on average (a plus means the forecast is too optimistic here) with its spread, and how many really heard links or places the forecast calls out of reach. With fewer than 5 it says there are too few to judge. It is never applied to the map. The TX power, gains and heights in the panel are used for both directions, and links that never worked are not in the data. In the known nodes list, a node with a measured direct link to the site also shows its measured RSSI and SNR (or the SNR from a repeater's neighbour list) and the forecast level. **Use my radio's measured noise floor** puts the median noise floor your radio measured in the last 24 hours in place of the thermal noise floor where it is higher, which lowers the sensitivity and so the reach; it is off by default. That is the noise at your own radio: right for what your radio hears at its own site, a guess for any other site.

Limits: this is a theoretical forecast from terrain only, with no buildings, trees, noise or other radios, for one hop from the site; a good spot can fail and a spot out of reach can work. The terrain tiles come from the internet (AWS Open Data, or your own tile server from **Line of sight elevation**), so that host sees the area you check. Without terrain data the tool says so and draws nothing. Everything is computed in your browser and nothing is sent over the radio.

**Terrain**: **Terrain tiles** (worldwide, about 24 m per cell, no buildings or trees) or, in the Netherlands only, **Netherlands: buildings and trees**. The latter reads the AHN height model from PDOK at 2 to 5 m per cell (2 m up to a 2 km radius, 5 m at 5 km; radius 1, 2 or 5 km): buildings and trees block the signal, receivers stand on the bare ground and the site antenna counts from the bare ground. Water has no AHN data and takes the terrain tiles. Outside the Netherlands the choice is off; a site without AHN data gets a message instead of a map. Receivers count as outdoors: walls and indoor loss at the receiver are not in it. When the site antenna is lower than the surface at its own point, the tool asks 3D BAG once which building stands there. Below the roof of a building (within one cell, 2 to 5 m, of its outline) it counts as indoors: that building is no obstacle, and every point gets a building entry loss instead (the ITU-R P.2109 median for a traditional building, about 14 dB at 869 MHz). Otherwise it counts as under trees: no building loss, the trees round the site are no obstacle, and each direction gets a vegetation loss for the metres under them (ITU-R P.833: about 1 dB for a single crown, at most 25 dB deep in a wood, at 869 MHz; typical values, real trees vary a lot). A structure that 3D BAG does not have also counts as trees, and so does a house that touches the trees round the site. The panel says under the site which case applied. If 3D BAG does not answer, the site counts as indoors and the panel says that the building check was not available, with **Try again**. Use the rooftop pick for an antenna on the roof. Only diffraction over roofs is modelled, not signal along streets or reflections off walls, so with the antenna below the surrounding rooftops the forecast is on the low side. The hosts that see the area you check are PDOK (the heights of the disc), the terrain tile host (for water) and 3D BAG (only a site below the surface, and the rooftop pick). It is still a theoretical model: compare it with your own links under **How good is this forecast here**.

**Rooftop (Netherlands)**: **Pick rooftop** looks up the building at the site in 3D BAG (its highest roof point) and the bare ground from AHN, and sets the site antenna to roof plus **Mast above the roof**. Without a building there it uses the AHN surface (a tree or other structure), else the ground. The panel shows the roof, the ground (metres above NAP) and where each came from; under the site it also shows the ground height the run used and its source.

**Compare**: **Keep for comparing** keeps the finished forecast (up to three, A to C, each with the radio settings it had). **Show on the map** switches between **Current**, each kept forecast, **Difference** (where only one of two reaches and where both do, with **From** and **To** when there are three) and **Best of** (the highest margin of all, for example for a planned second repeater). The areas in km² are listed below. Kept forecasts are gone when the tool closes.

**Export and share**: **GeoJSON** and **KML** save the bands the map shows (or the compare view) as polygons for QGIS, geojson.io or Google Earth. **Copy link** copies a link to this map that opens the tool with the same settings; it works on this RTFM-EV only. **Copy parameters** copies the settings as text that another RTFM-EV can take with **Paste parameters** (a link pasted there works too). The link and the parameters contain the site's position (not its name): share them only if that is fine. Opening them fetches the heights for that area again from the same hosts.

<!-- id: tools -->

## Tools

The Tools section of the sidebar holds these views, grouped by task: Chat tools, Map, Monitor, Packet tools, Network and assets, Protection and Library. Click a group heading to fold it; the sidebar remembers it. With Customize sidebar you can move the groups, reorder tools within their group, or hide tools. The command palette (Ctrl+K) lists the same pages under the same groups, in the same group order.

### My Node

Statistics about your own radio: radio details (frequency, bandwidth, model, firmware) and charts over a time range you choose, from 20 minutes to a year or a custom range. Charts include packets and bytes, RSSI and SNR with the noise floor, **Airtime utilization**, **Receive errors**, nodes heard, neighbors, path hash width, busiest channels, and the **Directly heard radar**, which plots nodes heard at 0 hops by bearing and distance. Charts zoom with the scroll wheel, pan by dragging and reset on double-click. The **Live signal** card plots the RSSI of every packet heard in the last 2, 5 or 15 minutes, coloured by packet type, against the noise floor (dashed line). Its meters show the last packet (with its SNR), the noise floor, the strongest packet in that window and the **Margin**: how far the last packet was above the noise floor. LoRa can still decode packets below the noise floor, so a negative margin does not mean a packet was lost.

My Node is the built-in dashboard (listed first on the Dashboards page). Until you change it, it shows the sections in the order described here. Press **Edit** to move, resize or remove cards or add others; **...** > **Reset to default** brings the original layout back. Its time range is remembered in this browser. See **Dashboards** above.

The battery, noise floor and airtime charts show the current radio plus the history it inherited from a radio it replaced. When there is more than one radio, or history from before radio tracking, a **Radio** picker appears next to the time range: **Current radio**, one specific radio (with what that radio inherited), or **Before radio tracking**.

### Mesh Health

Each tab has its own address (for example `#mesh-health/loops`), so a tab can be bookmarked; plain `#mesh-health` opens the tab you used last.

- **Adverts:** direct and flood advert counts per contact, a searchable contacts table, hop and hash mode charts, an activity heatmap, and alerts for nodes that advertise too often (flood adverts only). The hash mode chart marks **your radio**'s width. Nodes heard using fewer bytes per hop than that are listed under it and get a warning sign next to their name in the table: hops on their packets can be mistaken for another node that starts with the same bytes. A node whose width is unknown (only heard directly) is not marked, and nothing is marked when your radio's firmware does not report its own width. **Reception limits** counts, since the app started: new contacts made from adverts in the last hour against the hourly limit, new nodes not added because of it, adverts left out (older than the last one, or the same one again later), route updates left out, and how many new contacts wait for the search for old direct messages.
- **Requests:** request and response traffic this node has heard.
- **Prefix collisions:** contacts that share a 1, 2 or 3 byte public key prefix. Shared prefixes make hops ambiguous.
- **Relay reception:** for flooded packets heard more than once, which relay delivered each copy and with what signal. The totals and the per-relay table cover the whole window, with no row limit. The per-relay table also shows how often a relay's copy arrived first and how many packets you heard only through it. Expand a relay (the arrow before its name) for its activity and signal over time, packet types, hop counts and recent copies. The per-packet table pages through stored copies; pick the rows per page below it. Stored copies are kept 2 days by default; before that they are folded into an hourly per-relay history (kept 365 days by default, **Relay history, hourly** under Data retention), so windows longer than the stored copies still show per-relay totals and charts.
- **Power outage:** which nodes would stay online when the grid goes down, based on each node's power source (the contact override, else the power icon in the name; DTIS nodes are solar + battery). Battery and solar nodes stay online; mains and unknown nodes go dark (unknown counts as mains). Shows the share that survives, the power source mix, and the islands the surviving nodes form over heard advert-path links (only between nodes with a location), so you can see where the mesh would split. Choose repeaters + rooms or all nodes, and how recently they were heard. Click a column header to sort the node table; the table is paged by the same **Show max rows** setting as the Adverts table, and a go-to-top button appears once you scroll down.
- **Spam & bots:** statistics about channel messages flagged as spam, malformed or duplicate, and messages from senders on a bot list, for the chosen time range and optionally one channel. Tiles show each count and its share of channel traffic. **Bots** counts messages from senders that are on an enabled bot list today; the number flagged on arrival next to it does not change when the lists change. The chart shows the trend as counts or as a share. **Offenders** has three tables (senders, channels, source repeaters) that sort on a click on a column header and download as CSV; **Show max rows** sets how many rows a page shows (10, 25, 50, 100 or All), the same setting as on Adverts and Power Outage. **Filters** shows what Spam Guard did with the messages it analysed (stopped, would have stopped while nothing was being withheld, as in Monitor mode, let through, held, clean), which kind of block caught them, your own This is spam and Not spam answers, the cause of malformed messages, and packets per OpenHop rule. Outcomes are recorded from the version that added this tab; older messages count as having no recorded outcome. **Copy summary** puts a short text report on the clipboard and **JSON** downloads the whole report. **Scramble names** replaces sender names, private channel names and OpenHop rule names you wrote with codes, on the page and in every export, so the numbers can be shared. Nothing on this tab is sent over the radio.
- **Packet types:** received packets over time, split by payload type, route or path hash size, with the other two as filters, as lines or stacked.
- **Firmware updates:** meshcore_fuota firmware update traffic heard from direct neighbours, grouped by update campaign.
- **Loops:** packets whose path passes the same relay id more than once, found in the copies your radio stored (the same copies as Relay reception, kept 2 days by default). Each repeated id gets a kind. **Loop**: the id is 2 bytes or longer and exactly one known node has it. **Probable**: several known nodes have the id, and one is left after dropping every node with a location that is farther than the **Longest radio hop** from all of its neighbours in the path (neighbours count when exactly one located node has their id). **Possible**: a 1-byte id, an id no known node has, or more than one candidate left; it may be two different nodes. A packet takes its strongest kind. The packet table marks the repeated ids in the path, pages by 50 and filters by kind; click the packet type to open the stored packet. Below it, **Looped packets per node** counts each packet once per node; ids that no node resolves have their own row. **Smallest hop id** (default 2 bytes; 1-byte ids are mostly noise) and **Longest radio hop** (default 80 km) are kept in this browser. Only what your own radio heard counts, and nothing is sent.
- **Scope audit:** per repeater, the regions it says it floods next to the regions of the scoped (transport-flood) packets your radio heard it forward. A copy counts for the relay it was heard from (the last hop) when that id is 2 bytes or longer and exactly one known node has it; the region is named from **Known Regions**. A repeater's list is the last region answer you fetched yourself: the **Regions** pane on its dashboard, the `region` command in its Console, or **Discover regions**. The app keeps that answer, so it survives a restart; it never asks a repeater for its regions on its own. Flags: a declared region that was never heard (orange), a heard region it does not declare (red, also when it declares it as blocked), and **Unknown scope**, the share of its copies whose region is not in Known Regions. A declared name that is not in Known Regions cannot be recognised in traffic and is drawn dashed instead of being flagged. **Not heard** means it has a list but no copy in the window came from it; relays heard without a stored list are behind **Also show**. Only what your own radio heard counts, and nothing is sent.
- **Route watch:** routes you define (two or more repeaters or room servers in order), each judged from the stored packet paths. See **Route watch** below.
- **Link walk:** the observed links of one node, walked node by node. See **Link walk** below.
- **Clocks:** how far each node's clock is from this server, from the newest advert of each node in the last 7 days. See **Clocks** below.
- **Trends:** traffic over time, the former Mesh Trends page (`#mesh-trends` still opens it). See **Trends** below.

### Clocks

The offset is the time a node put in its advert compared with when this server heard it. Within 2 minutes counts as **In sync**. The tab shows the counts, a histogram from far behind to far ahead, your tracked repeaters (always listed), and the other nodes that are out of sync, largest offset first. Click a column to sort, **Repeaters only** to filter, or a row to open the contact page. Reading the tab sends nothing.

**Sync clocks...** is for tracked repeaters that are behind or have no reading. It asks for confirmation first, then logs in to each repeater over the mesh in turn, 5 seconds apart, sends the current time and shows the result per repeater. It uses the password this browser remembered for that repeater, otherwise a blank one; setting a clock needs admin permission. A repeater's clock can only be moved forward, so check that the time on your device is right. The offset in the list changes when the repeater advertises again. The note about this server's own clock counts only nodes it has known for more than a day.

### Route watch

Route watch tells you when traffic stops following a route you care about. A route is two or more relays (repeaters or room servers) in order, for example the hops from your town to the next one. It only reads the packet paths your radio already stored (the copies also used by Relay reception and Loops, kept 2 days by default): it never sends a trace, ping or path discovery.

- Add a route under **Mesh Health > Route watch** with **Add a route**: pick each relay by name, or type a public key or a hex prefix. **Watch route** in a message's path view adds the relays of that path, and **Watch route** on a link page adds both ends of the link.
- A packet follows the route when the route's relays appear in its path in that order. Other hops may sit between them, up to **Max hops first to last node** (default 8). With **The reverse order counts too** (on by default) the opposite direction counts as well. Copies of one packet count once.
- **Match width** (default 2 bytes): paths whose hop ids are narrower are ignored. At 1 byte many relays share an id, so matches can be false.
- The judgement covers the last **Window** hours (default 6, at most 24): **Healthy** with at least **Packets for healthy** (default 5), **clear** from **Packets for clear** (default 15) and **marginal** below that. With fewer packets the route is **Unhealthy** when every relay was seen as a hop in some stored path, and **No coverage** when one of them was not seen at all. Your radio is the only observer, so a route outside what it hears always shows No coverage.
- **Preview on stored data** shows the result before you save, with the matching packets per day.

Each card shows a traffic light, the counts, the relays (struck through when not seen in the window), a strip of the last 30 days (UTC, the worst state judged each day) and the recent matching packets, which open in the packet view. The server checks every 5 minutes, also when no browser is open. An alert goes out only when a route that was healthy turns unhealthy or loses coverage, and a note follows when it is healthy again; turning bad again within 6 hours of the previous alert is stored without push or buddy line. A bad state is only judged once the radio has listened for the whole window, so a restart or an outage does not raise every route. Alerts go to Web Push (the switch is in the Route watch tab) and to the desktop buddy (**Watched nodes and routes**). Changing a route's relays or numbers starts its judgement and day strip over.

### Link walk

Link walk shows one node in the centre with its observed links around it. It opens in two places: the tab **Mesh Health > Link walk**, which starts at your own radio, and **More > Link walk from here** in a node's popup on the Node Map. Click a neighbour, in the drawing or in the list, to walk to it. The breadcrumb and **Back** retrace your steps; **Find a node...** starts a new walk from another node. The node is in the address, so you can bookmark or share a step.

It is passive: it only merges what is already stored from the last 30 days, and sends nothing. The chips tell where a link is known from:

- **measured here:** your radio received the node directly and measured the signal.
- **traced:** a trace you ran earlier went over the link and came home. Its SNR is the average of what each side reported.
- **neighbour table:** a repeater reported it in a neighbour list you fetched earlier.
- **overheard relay:** the two nodes were next to each other in the path of a packet or advert you received.
- **stored route:** the two nodes are next to each other in the route held for a contact. Routes you set by hand do not count.

The colour is the average SNR: your own measurement when there is one, then a trace, then the neighbour table. An overheard relay or a stored route has no SNR, so many links between other nodes are grey; those are ordered by the number of packets. A solid line is measured or from a neighbour table, a dash-dot line comes from a trace, a dashed line an overheard relay, a dotted line only a stored route. The drawing holds the 12 strongest links (6 on a phone), the list all of them. A path, and sometimes a trace, names relays by the first bytes of their key: when several nodes fit, the link is only recorded if one of them is clearly the nearest. So a link can be missing, and now and then wrong.

### Trends

The **Trends** tab of Mesh Health. **Historical** shows stored breakdowns: Network, Messages, Activity, busiest channels, packets per hour, path hash width, region scope, noise floor and MQTT broker stats. **Live · this session** shows packet statistics. Its short windows (1, 5 and 10 minutes, and this session) come from your browser; longer windows are computed from the database.

**New nodes per day** (Historical, under Activity) shows how many nodes were heard for the first time, one bar per hour (**24h**), per day (**7d**, **30d**) or, with **All**, per day, week or month depending on how far back your contacts go. Days follow your browser's time zone. You can limit it to one node type. The line below gives the total and names the busiest bar. Click a bar to list its nodes; a name opens that node. **+** opens the chart large. It counts your stored contacts, so a deleted contact no longer counts.

### Watches

The home of **Node watch** (see above), in the Monitor group: the Web Push switch, the watched nodes with their state, and the recent alerts. **Edit rules** on a node opens its rules in place, with **Stop watching**. **Watch another node** takes a node's name (pick it from the list) or its full public key. **Route watch** stays a tab of Mesh Health; the page has a button that opens it. Nothing here is sent over the radio.

### Event log

Write down what you changed or noticed, such as a firmware update, a new antenna or an outage, and see it as a mark on the graphs. Nothing is recorded by itself until you turn an automatic source on, and nothing is sent.

- **Add event** asks for a title, a category, a time (or a start and an end), what it is about (the whole install, one node, one channel or one own radio) and a note. Filter the list by category, subject, time and who added it.
- **Added by** tells your own events (**You**) from those of a file (each import by its date) and those of the app (the spam site and other automatic sources); such events carry a label. Choose one import and **Remove this import** takes out everything it added, also what you edited; your own events stay.
- A note can hold up to 10,000 characters and is shown as you typed it, in a fixed-width font, so columns lined up with spaces stay lined up. A long note is folded in the list; **Show the whole note** opens it. **Order** shows the newest or the oldest events first (by their start, all categories together); this browser remembers the choice.
- Your own categories: add, rename, recolour, reshape and delete them on the **Categories and marks** tab, or with **Manage categories** under the category in the event form (what you typed stays). Deleting one moves its events to Note. The note field can be dragged taller.
- As soon as there is an event, graphs with a time axis get a flag button beside the **+**. Switch **Show marks on this graph** on and tick the categories you want. The choice counts for that kind of graph.
- A moment is a thin line with a flag above the graph, a period a shaded band. Marks close together become one with a count. Hover or tap a flag for the details, click it to open the event. With the keyboard, the marks follow each graph as a list.
- An event about one node shows on the graphs of that node and on graphs of the whole install, not on those of other nodes.
- **Mark this moment**, in the flag button and in the large **+** graph, makes an event from the graph: click a moment or drag a period, and the time and the node are filled in. Esc cancels. Graphs with data of LAN observers do not have it.
- In the large **+** graph the marks carry their titles, and a shared image or animation includes them with a line that names them.
- **Automatic** tab: the app can add events itself from what it already stores: firmware updates of the connected radio and of repeaters (each with its own tick box), radio setting and app updates, a new radio, Spam Guard lockdowns, the time the host repeater was armed, and six kinds of spam wave. Every source is **off** until you tick it. A source that can look back asks **From now on** or **Also from stored data** and says how many events that adds. Spam wave sources have a level (**Times the normal hour** and **And at least**). Such an event is marked **Found by the app** and is yours to edit, hide or delete; a deleted one does not come back, and turning a source off removes nothing. A period that is still going on has no end yet; graphs draw it up to now, by the clock of your browser. The app never changes a title or note you edited, or a start or end you set. A source adds at most 10 events for one day, the spam and host repeater sources together 30; the source says so when a limit left something out. **Packet spike** also counts heavy request polling, which is not spam. Titles are written in the language you had when you turned the source on. A source that failed says so here. One more, **Spam site history**, is optional and also off: it adds the spam waves a Dutch spam site has documented. Type the address of its `data.json` and tick **Fetch from this address once a day**, or choose **Import a downloaded file** (nothing is fetched). Choose **Which waves** and, if you like, **Only waves from this day**. It is the only source that contacts a server, with a plain request that says nothing about your install. Its events are in their own category, **Spam site**, are about **Netherlands (spam site)** and show on every graph. **Fetch now** downloads again at once (at most one request a minute). A public name that leads into your home network is refused: use the IP address or a `.lan` or `.local` name. Every source that added events has **Remove its events**: it takes them all out after a question and switches the source off.
- A dashboard card with a graph has **Event marks on this card** in its settings (as set on the graph, show, hide). The **Recent events** card lists the latest entries.
- **Export CSV** (one row per event, for Excel: times in your time zone, notes with their line breaks), **Export JSON** and **Export Markdown** (to read) sit under the list; while it is filtered, choose **All events** or **What the filter shows**. **Import** adds the events of a CSV or JSON file. What is already there is left out, so importing twice adds nothing. An imported period that was still going on becomes a moment without an end. If you changed a note since the export, importing that old file adds a second copy of the event. **CSV separator** picks comma or semicolon for your spreadsheet. **Import**: a time without an offset counts as UTC, and the page says what was created, moved to Note or not read.
- **Compare before and after** (the arrows button on an event, also in the event form) shows stored values on both sides of it. Tick what to compare and pick 1, 3 or 7 days on each side: for your radio or the whole install packets per hour, noise floor, airtime, receive errors and battery; for a node the SNR of adverts heard directly and its stored telemetry; for a channel messages per hour. Each side shows the median, the middle half and the number of points; a period is shown apart. Both sides get the same length, shortened when the data does not reach that far, and with too few points no difference is shown. It shows a difference, not a cause, and lists the other events in the same time. Nothing is sent over the radio.
- **Categories and marks** holds the master switch, **Show marks on every graph** and the categories with their colour and shape. Built-in categories can be recoloured and hidden, not deleted. The same settings are under **Settings > Appearance and accessibility**.

### Mesh Discovery

**Discover repeaters**, **Discover sensors** or **Discover both** sends a short discovery request over RF and lists the nodes that answer. **Discover regions** asks nearby repeaters which regions they flood, so you can add them to your known regions.

### Performance

What RTFM-EV itself is doing. **Overview** shows the overall state (with the reason when something is off), uptime, the process and the host, tiles for CPU, memory, event-loop lag, asyncio tasks, packets per minute, database and radio timing and overdue background tasks, then charts and the cards below. The other tabs show one card in full:

- **Event loop:** the lag (how long a ready task waits to run) and every stall of 100 ms or more. For a longer stall the page shows what the process was running at that moment, as a short stack.
- **Background tasks:** every long-running loop with its state (healthy, running, overdue, idle, failed), interval, last run, duration and a 24-hour strip, plus all asyncio tasks right now.
- **Packet pipeline:** packets per minute and the time each step takes (parse, store, process, broadcast), with duplicates, decrypted and undecryptable packets.
- **Database:** file and WAL size, readers busy, lock waits and the slowest database calls of the last hour.
- **Radio link:** what holds the radio right now and what waits for it (with how long), how long radio operations hold the radio, errors, reconnects and the slowest operations.
- **Outputs:** MQTT and the other fanout modules, WebSocket clients, TAK Stream and web push.
- **Requests:** the busiest API routes with their timings and server errors.
- **Logs:** the latest warnings and errors from the backend log.

The page refreshes every 5 seconds. Live, 15m and 1h come from memory at 10-second detail; one row per minute is stored for 30 days for the longer ranges. CPU is the share of one core. Memory, threads, open files and the container limit are read from Linux and show "–" on other systems. Measuring costs very little and nothing is sent over the radio.

### Soundscape

Music made from the packets your radio hears. Start it with the sound button in the header (the wave icon) or on the **Soundscape** page under Tools; it keeps playing while you move between pages, until you stop it. Your browser only lets a page make sound after a click, so it never starts by itself.

Every packet type is a voice with a loop of its own: adverts, channel messages, direct messages, acks, paths and traces, requests and responses, and everything else. A loop speaks on its turn only when its packet type was heard since its last turn, with more notes when more came in. A clearer signal plays a higher note and a packet that took more hops echoes longer. Every packet is also a very soft high note at once. When the sender is a contact with a known position, the sound stands left or right where that contact is.

- **Mood:** nine styles, from a quiet ambient pad (Eno) to piano, a beat sequencer and five moods with a band. Each follows the chords, key and tempo of a reference piece, never its melody.
- **Music bed:** the held strings, pulse and band of the mood. Switch it off to hear only the packets.
- **Volume:** the level of the whole soundscape.

The page shows a light field: every sound is a light in the colour of its packet type, and a count per voice. **Full screen** puts the field on the whole screen for a wall display; its controls fade after a few seconds without a move. Everything is made in the browser and nothing is sent over the radio.

### Cockpit

A full-window scene for a screen nobody is using: your buddy flies a small ship, and everything that moves or lights up is what your own radio hears. Open **Cockpit** under Tools; leave with Escape, **Leave the cockpit** or the browser's back. It only shows: nothing here sends anything over the radio, and nothing is asked of the mesh.

- **Outside the window:** one streak for every packet, in the colour of its kind and brighter for a stronger signal. A quiet mesh drifts, a busy one is full warp. A flood fills the tunnel slowly; it never flashes.
- **Scope:** every node heard in the last 24 hours, by its real direction from your own position (north is up) and on a ring for its hop count. A hollow dashed mark is a guessed position, a halo is a node first seen just now. A node whose direction is unknown sits on the dashed arc under the rings; without an own position all of them do.
- **Radio, Speed, Node facts:** noise floor, last signal, airtime and battery; packets a minute by kind; and the node the ship is heading for. Now and then the ship jumps to a node that was heard lately, stops there and shows what is stored about it.
- **Chat:** you choose what it shows: **Off**, **Counts only** (the default) or **Names and text**. With names and text a direct message still shows its sender and a count only, unless you switch on **Also show the text of direct messages**. Flagged messages, blocked contacts and muted channels never show.
- **Your buddy:** an own 3D buddy sits in the seat with his back to you. He looks at an instrument that changes, turns round on a mention or a direct message, braces on an alert and nods off when the mesh is quiet. Any other buddy shows on a small cabin screen. With the buddy off the seat is empty.
- **When something is wrong:** a lost radio connection stops the engines and dims the cabin. A Spam Guard lockdown, a node watch condition and a distress call show as a steady colour on the matching screen.

**As a screensaver:** Settings > Appearance and accessibility > **Cockpit and screensaver** (or **Cockpit settings** on the page) has one choice for the app: **Off**, **Map camera** (the Node Map moves its camera) or **Cockpit** (over any page), and the minutes without input before it starts. Any key, click, touch or mouse move ends it, and the page is exactly as you left it, a half-written message included: the key or click that wakes the app does nothing else in it, also when a key is held down: a held Enter, Space, Backspace or Delete stays without effect until you let it go. It does not start while a dialog or menu is open, while the map, the visualizer or the soundscape is in full screen, while the map's own screensaver is running, while the cursor is in a search or settings field (any field other than the message box: a settings field saves what is in it when it loses the cursor), or while a distress call is open. A distress call that comes in ends it; the first key or click after that only brings the app back and does nothing else. It is off until you switch it on. **Start screensaver now** starts it once without waiting, also while the choice is Off or Map camera, and changes no setting: on the Cockpit page, under the screensaver choice in the settings, or as **Start cockpit screensaver** in the command palette (Ctrl+K). **Start in full screen** also asks the browser for full screen and leaves it again afterwards; leaving full screen yourself (Escape) ends the screensaver. The click or key that starts it does not end it; any key, click, touch or mouse move after that does. If it cannot start (no WebGL, a part of the page in full screen, the map's own screensaver running, an open distress call) a message says why.

**Making it yours:** **Customise cockpit** on the Cockpit page opens the editor beside the scene, and every change shows at once. You choose the **hull** (Dart, Barge or Pod: another canopy and nose, the instruments stay where they are), which **instruments** stand in each of the six places (up to four in one place, which then take turns; an empty place folds its screen away), **own colours** instead of the theme's (with ready-made sets, and a warning when the instruments would be hard to read) and how **space outside** moves (streaks, slow stars or a star field). Besides the five instruments the cockpit starts with there are **Protection** (Spam Guard on, off or in lockdown), **Watches** (an open node watch condition or distress call), **Clock** (time, date and how long the radio has been up), **Packet kinds** (packets a minute by kind, as bars) and **Text** (a line you type, such as a call sign). The cockpit you make is kept in this browser; **Save** puts a copy on the server so you can pick it on another device, and a few ready-made cockpits are in the same list. The editor also holds the **layout** (Auto, Full, Compact) and says which places this window shows: in the compact layout the instruments of the places without a screen take turns on the right screen, so no place is left out (an instrument that stands in two of them shows once, and of two Text instruments the first line). In a narrow window the editor is a sheet along the bottom, and **Show the cockpit** moves it aside in every window. An instrument that raises an alert comes forward on a screen that takes turns and stays up while the alert lasts. The chat level covers messages and who sent them, also the name of who calls in distress on Watches; the names of nodes (Node facts, a node watch) are not messages and show at every level. Nothing in the editor sends over the radio.

The same settings hold **Motion** (Full or Calm: calm has no flying streaks and no camera movement), **Quality** (Normal or Low), **Layout** (Auto starts a phone held upright on the compact set: the scope, one screen that takes turns and the speed strip; Full and Compact hold on any size), a switch for each instrument under **Instruments shown** and **Warp intensity**. They all belong to this browser. When your system asks for less motion the cockpit starts calm, and the screensaver waits until you have chosen a motion yourself. The colours follow your theme. Without WebGL the page says so and the screensaver does not start.

### Spam Guard

Spam Guard stops channel spam at your repeater. It looks at behaviour, never at people or opinions: the same text sent under several made-up names, floods of copies, and repeaters that spam enters the mesh through. Switch it on in **Settings > Protection > Spam Guard**; the page then appears under Tools.

It starts in **Monitor**: spam is detected and shown, but nothing is blocked. Leave it there for a day and check what it would stop. **Protect** makes your host repeater stop forwarding what a block catches. That only changes anything on air while the host repeater is armed.

An **OpenHop** radio forwards on its own, so there Protect writes the blocks into the node's policy, as rules whose names start with `rtfm-spam:`, placed around your own rules. Your own rules are left as they are. The end of each rule name says where the block came from: `(yours)` for one you made or kept, `(duplicate)` for routine duplicate suppression, `(auto)` for the rest. Messages the node's own companions send, yours included, are never dropped by these rules. This needs the API URL and token under **OpenHop management** in Settings, and it switches the node's policy engine on. The rules are taken off the node again when you go back to Monitor, pause, switch Spam Guard off or shut RTFM-EV down. A private channel is only enforced on the node after you tick **Also enforce on the OpenHop node** for it on the Channels tab of the Spam Guard page, because that copies the channel key to the node. Nothing is written to a node that already runs SpamGuard.

- **Overview** shows the mode, whether everything is working, and how much spam was stopped or let through. With more than one protected channel, **Show the graphs for** shows the graphs of one channel (the numbers above them stay for all channels). Under Mode and Sensitivity are **Switch to Protect by itself after watching** (off by default; when on, the Overview says when that will happen or what it is waiting for, with **Stay in Monitor** and **Watch again**) and **Lockdown**, for a heavy attack: for a while only names it already knows get through, each from the repeaters they are usually heard from. During a big flood (many made-up names at once through many repeaters that normally carry ordinary chat) Spam Guard starts a 15 minute lockdown by itself. It goes on only while the flood does, for at most 2 hours a day; your own lockdown has no daily limit.
- **Long lists** have a heading with a count. Click it to fold the list; it stays folded in this browser. **Show more** brings the next rows and says how many are left. **Active blocks** are grouped by kind (repeaters, routes, texts, words, links, lockdown). The names behind **Trusted contacts** start folded.
- **Active blocks** lists the blocks, each with the reason and when it ends. Every automatic block ends by itself. **Clear automatic blocks** removes them and holds them off for up to 24 hours, like a block you remove yourself. **Most rules at once** is below the list.
- **Channels** has the channels it reads (search for a channel to add it), each with **Block listed bots here** and **Detect spam here**.
- **Exceptions** starts with **Known people**: who Spam Guard knows or is still learning. Search for a name, **Trust** keeps it for good, **Forget** makes someone count as new again. Below it are the exceptions (trusted names, trusted contacts, never-trusted names, repeaters never to block, allowed texts). **Trusted names** is your own list. **Use the Trusted names list** switches it off, for spam that echoes a trusted name: the names on it then get no exemption, but the list is kept and you can still edit it, so switching it back on trusts them again. A name Spam Guard learnt as known by itself stays known. **Trusted contacts** counts the names of your favorites, contacts pinned to the radio, and people you exchanged direct messages with as trusted. "Exchanged" needs a message you sent from this app: for messages from before that was recorded it counts once one of them was confirmed, or once you write again, and people you wrote to only from another app on the same radio do not count. A contact you have only heard does not count: someone like that gets through once Spam Guard knows them, or when you mark the contact as a favorite. The list follows your contacts by itself and you can switch it off, since names can be faked. A name on **Never-trusted names** is never learnt or trusted, so it stays off the Known people list; it is not blocked. At the bottom are the settings for when a name counts as known. **Learn Known people by itself** switches the automatic learning off: Spam Guard then adds no new names to Known people and counts no messages, also no learning from stored chat on a start or reset. Names already listed stay until they age out or you click **Forget**, and the risk is that new people never become known by themselves. The **Add to Known people** button on an incoming channel message (shown while Spam Guard is on) makes its sender known at once, with learning on or off; it is refused for a blank name or a name on Never-trusted names, and a name added this way ages out like a learnt one.
- Each protection function has a tab of its own with its settings, each with a note on its side effects: **Blocking by source repeater**, **Blocking by message text**, **Duplicate suppression** and **Sender names**. A timing is on the tab of the function that uses it. **Long window (slow spam)** and **Automatic blocks last for** are used by more than one function, so they are on each of those tabs: it is one setting, and changing it on one tab changes it on the others. **Save settings** saves the changes of every tab together.
- **Blocking by source repeater** also has **Possibly genuine, held**: messages from normal-looking names that were held. **Let through** trusts that name, **Clear list** empties the list. Below it, **Block a repeater yourself** adds a repeater block, which can be limited to one channel; that makes fewer rules. **Blocking by message text** has **Block a text yourself**. A text you block yourself needs at least 12 characters and only stops names Spam Guard does not know: it never blocks what people it knows say. Text blocks, and repeater blocks that also stop known people, last at most a week.
- **Messages** shows what it read and why it did or did not act. Use **This is spam** and **Not spam** to correct it. The same two buttons are on every channel message in chat. A caught message says by which block and in which channel. Messages, held messages and the activity list each have a **Newest first / Oldest first** switch (newest first by default). **Clear list** only empties the list on screen: Spam Guard keeps using those messages as evidence.
- **Spam sources** shows which repeaters spam arrives through. **Remove** takes a repeater off the list until new spam arrives through it.
- **Bot lists** holds the bot lists, see **Bot lists** below. This tab also works while Spam Guard is switched off: the page then shows only this tab, and Settings opens it with **Open bot lists**.
- **Settings** has the profiles and the evidence log. With **Keep an evidence log** on, it keeps what it read and your This is spam / Not spam answers for the number of days you set. You can download that log, also scrambled (names replaced by codes, for sharing), and **replay** it with the settings in the form to see what they would have stopped. A replay changes nothing. At the bottom, **Start again** has two separate resets: **Forget what was learnt** removes every block (also your own), the known names and routes, the spam sources, the lists and the numbers; **Settings back to defaults** puts the settings and exceptions back to those of a fresh install, except the trusted and never-trusted names, which are kept.
- Two settings worth knowing. **Block repeats from** sets whose repeats duplicate suppression holds back: other names sending the same text (the first sender may send it again), the same name only, or everyone. **Treat malformed messages as spam** flags messages of random characters, or from a sender whose clock was never set, and counts them as a made-up name.
- The **repeat guard** (under Duplicate suppression) holds back one name sending the same message over and over: after 3 copies in 10 minutes, further copies from that name wait an hour. Their first copies and anything else they say still go out. **Treat unreadable random text as spam** counts short meaningless text from a name Spam Guard does not know as a made-up name. A first name with a random tag stuck on (like `Marco-7fq2k`) counts as made-up too, a call sign after a name does not.
- A name counts as **known** after three genuine messages. A fresh Spam Guard learns its first known people from the chat stored in the last day. Regulars caught by a block while heard from their usual repeater keep counting towards known, and regulars saying the same greeting are never a spam campaign.
- **Policy** is only there with an OpenHop radio. It is the node's own policy editor: the engine switch, the groups and the rules. The node does the filtering. While Spam Guard is switched on the editor is here and not under Settings > OpenHop; with Spam Guard off it is back there.

A repeater is shared. What yours does not forward disappears for everyone behind it, and they cannot see why. There is on purpose no button to block a person by name. A bot list with **Block forwards** on is the one exception: it stops the names you put on it, see **Bot lists**.

In chat, **Hide spam** in the filter menu hides flagged messages and keeps them out of unread counts and notifications. A repeater block stops your repeater from passing messages on; in your own chat they still appear. Turn on **Mark what a repeater block catches as spam in chat** (Blocking by source repeater, off by default) to give new ones the Spam marker too, so Hide spam hides them. Trusted names and allowed texts are not marked. A repeater carries messages from many people, so genuine ones can be hidden as well: look under **Possibly genuine, held**. A message that duplicate suppression caught as a repeat carries a **Duplicate** marker. That is not a spam flag, so Hide spam leaves it; **Hide duplicates** in the same menu hides those.

**Profiles.** On the **Settings** tab, **Profiles** keeps sets of detection settings under a name, together with the mode. Use them when the situation changes: one for a spam wave, one for an event, one for normal days.

- **Save current as profile** stores the settings that are in force now.
- **Apply** first shows every setting that will change, with the old and the new value. A profile that switches to **Protect** says so and asks for your confirmation, because from then on your repeater does not forward what Spam Guard blocks.
- **In use** names the profile you applied last. If you change a setting afterwards it says **modified**, and you can **Save to profile** or **Revert**.
- **Export** downloads a profile as a file you can give to someone else. **Import file** adds a profile from such a file. Importing never applies it: look at what it changes first.

A profile never contains your protected channels, channel keys, exceptions, the pause or the evidence log settings, and applying one does not touch them. Nothing switches on its own. While the form below has unsaved changes, save or discard them first.

### SNMP

Every node that has SNMP set up on its contact page, in one table. Each row shows the status, name, address, schedule, last good poll and last error, with the main values side by side: firmware version, uptime, free heap, largest free block, connected MQTT slots, packet queue depth, WiFi RSSI, noise floor, receive errors, last RSSI and last SNR. A node whose last poll failed is marked **Failing** in red and listed first; its values are then those of the last good poll. Click a column header to sort.

Click a row, or the arrow in front of it, to open that node's own page (see below). **Poll now** reads one node and **Poll all now** reads them one after the other. Polling goes over your network (UDP) and never uses RF. **Auto refresh** only re-reads what the server has stored, every 10, 30 or 60 seconds, or not at all. How often a node is polled is set with **Poll on a schedule** on its contact page. Click a node's name to open that page.

The node page shows one node in full. At the top are its status, address, last good poll and schedule, with **Poll now** and **Open contact page**. Pick a time range, from 20 minutes to 30 days, or **Custom** with a start and an end. Tiles show the newest values and how often the node rebooted in that period. Below them are graphs of the stored polls: uptime, packets, receive errors, air time, noise floor, RSSI and SNR, MQTT slots and queue depth, memory and WiFi RSSI. They zoom with the scroll wheel, pan by dragging and show values on hover. All values of the newest poll are listed at the bottom. Newer DMC observer firmware also reports battery, MCU temperature, reset reason, duplicates, duty cycle, error flags, the duty gate, packet filter drops and neighbours; a value the node does not report is left out, and a battery or temperature the board cannot measure shows **n/a**. Each reboot in the range is listed with the reason the node gave for it.

DMC dev builds from 26 December 2026 or later (the released v1.19.0.1 does not have them) add two packet filter rules, shown with the filter values. **Made-up hops** shows how many hashes are on the list and the run (how many of the first hops must all be listed), and what the rule dropped. **Airtime gate** shows whether it is on, its limit in percent of an hour, how many neighbours are at the limit (also counted with the gate off) and what it dropped. **off** means the list is empty or the gate is off, **unknown** means the node does not report the value, as firmware without these counters does not. With these rules on, a repeater relays less than it hears, so missing relays of channel messages or adverts can be the filter and not a radio problem. These values are not sent to Home Assistant.

Packets, errors, air time and skipped publishes are counters that only go up since the node started. With **Counters** set to **Rates** the graphs show the increase between two polls, per minute, and air time as a percentage of the time; a reboot is left out instead of drawn as a drop. **Totals** shows the counters themselves. The graphs need at least two stored polls in the range, so turn on **Poll on a schedule** for a node you want to follow.

### Network Scan

Looks for MeshCore devices on your local network (WiFi or wired), checked by the server, never over the radio. Enter one or more addresses or networks, such as `192.168.1.0/24`; networks the app already knows (the address of your radio and of nodes with SNMP set up) are offered under the field. Only local network addresses can be scanned, at most 1024 per scan.

**Ask for SNMP** (on by default) asks every address for the MeshCore SNMP values. Observer repeaters and room servers and meshcomod companions with SNMP on answer with their name and firmware. A device with another community does not answer at all, so enter the community you use. Reading over SNMP changes nothing on a device.

**Ask the app port** (off by default) connects to the companion protocol port (TCP 5000) and asks each device what it is: companion, repeater, room server or sensor, with its name, model and firmware. Any MeshCore device with WiFi app access answers, whatever firmware it runs. A stock MeshCore WiFi companion serves one app at a time, so this check disconnects the phone app or other program that is using it. The radio this RTFM-EV uses is always left out.

**Ask the web config page** (off by default) asks every address for the status page of a DMC observer repeater or room server (HTTP port 80). It only answers while the web config page is running on the node (started with `start webconfig`), also when SNMP is off. The status page needs no login and nothing is changed; other web servers on your network are not listed. A node found this way is matched to its contact on the start of its public key, and **Open web config** opens its page in a new tab.

Each device found is listed with its address, what it answered on and its firmware. A device that matches one of your contacts (on its public key, or on a name only one contact has) links to that contact, and **Set up SNMP** stores the address found on the contact, with polling off; the community you entered goes with it. Other SNMP devices, such as printers or routers, are hidden until you tick **Show other devices**. The last results stay until the next scan or a server restart.

### LAN Observers

Shows what the observers on your own network report: repeaters and room servers with MQTT observer firmware that send to an MQTT broker of your own. Off until you fill in that broker. RTFM-EV only reads. It sends nothing to the broker, and what an observer reports never goes onto the mesh or to an integration; there is no setting for that.

**Broker**: the address, port and login of your broker, TLS, the topic prefix and how long the history is kept. **Read filter statistics** also reads what the packet filter of your repeaters dropped; switched off, what was stored no longer shows and goes with **Keep history**. **Read packets** also stores the packets the observers hear and send, for the Packets page, with a limit in days and in number. The saved password is never shown; when you change the address, the port or the protection you type it again. The broker is yours: if it is set up as a bridge that passes messages on to another broker, RTFM-EV cannot see or stop that.

**SNMP in a viewpoint.** When an observer is also a contact with SNMP set up, Mesh Health, Trends shows what MQTT and SNMP report side by side, each with its age, and all SNMP values below; a value a source lacks reads **unknown**. SNMP only says how many neighbours a node has, so none are drawn on the map. **Offer SNMP-only nodes as a viewpoint** (broker settings, off by default, kept in this browser) adds nodes that answer SNMP but are no observer: status and counters only.

**Viewpoints**, under **Read packets**, puts a switch in the top bar with whose data you look at: **My radio** (every time you open RTFM-EV), one observer, or **Merged**: several sources together, each packet once. Tick which sources take part; this browser remembers that. A bar on every page says whose data shows, with **Back to My radio**. Packets (Live feed, History), the Node Map, the Contact manager, channels, Message Search, the page of a single link and the tabs Packet types, Trends, Link walk, Adverts, Clocks, Prefix collisions and Relay reception of Mesh Health can be looked at this way; **Open link** on the map or in Link walk shows what was reported about one link; every other page shows a notice that it only has your own radio. The top bar, the chat list and alerts always belong to your own radio. What you see through an observer cannot be selected, copied, shared or exported, and nothing in RTFM-EV acts on it. What an observer sent itself does not count as heard. **Merged** leaves out packets of observers when your own packets of that hour are partly deleted, because they could count twice; the page says how many and up to when.

A channel then shows the messages those sources heard, as plain text: no links, previews, pictures or translation. Each says who heard it, and one your own radio does not have is marked **not heard by your radio**. They never notify or count as unread, and direct messages are not there. What you write in the box goes out over your own radio. Under **Viewpoints** two switches, both off, let you do something with what only an observer heard: **Add a node as contact** and **Reply to a message**. Each asks once more and says what happens. The switches are off or on for every browser, and the server refuses to add a contact while that one is off; it never changes a contact you have. A message you deleted from your own chat can still show through one observer, because the observer heard it too: it goes with **Keep history**, or when you remove the observer. Who you blocked does not show, by name or by key.

**The mesh through an observer.** The Node Map then shows the nodes the chosen sources heard and the links in what they reported; press a node or a line for who heard it, when and with what signal. The Contact manager shows the same nodes as a list to read, and Link walk one node with its links. In **Merged**, a node that is not in your own data gets a purple ring, and **Not in my own data** in the list; a link that is not in your own packets of the chosen period gets a purple line. A link is only drawn when the start of the key in the path fits exactly one known repeater or room server; the page says how many reports are left out. The map opens at your own start view and does not move to a node by itself, because the servers with the map pictures see which area you look at. You cannot message or export these nodes, and adding one to your contacts takes the switch above.

**Add observer** takes the public key, a name and a colour. Only nodes on the list are read. Nodes that send to your broker but are not on the list appear under **Also on your broker**, with their key only. The radio RTFM-EV itself uses is refused.

The list shows each observer with its state (**Silent** after 15 minutes without a message), last message, battery and noise floor, and with **Viewpoints** on a bar per hour of what it heard in the last 24 hours. The switch stops reading it. Press the name to open its page: state, uptime, airtime, packet counts, receive errors and radio faults, then **Packets heard** by type, **Signal** (RSSI against SNR of its newest 500 packets), **Packet filter** (needs **Read filter statistics**; what its filter dropped, or in a dry run would have dropped, per rule and over time, with a dry run shaded, and the rules **Made-up hops** and **Airtime gate** with their settings), **History** with battery, noise floor and airtime, from two days on also the noise floor per hour of the day, and **Settings of the observer** (read only). **24h**, **3d**, **7d** choose the period, up to how long you keep history. **Packets heard** needs **Viewpoints**, **Signal** needs **Read packets**. In **Packet filter**, **off** is an empty list or a gate that is switched off, and **unknown** is a value its firmware does not report, which is not 0. With these rules on, a repeater relays less than it hears, so missing relays can be the filter and not a radio problem. Hints name what is not set up on the observer, with the command to type there. Messages that were refused are counted at the bottom of its page. Nothing on these pages can be shared or exported. **Set up an observer** at the bottom of the list has the commands for the observer side.

### Wardrive

Only there when the wardrive plugin is on (`MESHCORE_WARDRIVE=true`). One page with a **Map**, a **Reports** and a **Drivers** tab.

**Map**: the coverage map, after map.mesh-hunter.eu, over everything the wardrive drivers stored. Choose **Hex** (cells coloured by the strongest signal in them), **Points** or **Auto** in Filters, and zoom, **North up** and **3D view** on the buttons at the top right, the same as on the Node Map. Pick drivers, a sender (the target picker) and a time range (quick ranges or From/To; **Copy absolute link** freezes it) at the top; Filters narrow by packet type, sender id and path, and **All** lifts those narrowings. Tap a reception for everything stored about it, with **Locate this sender** and **Ignore this ID**; tap a cell for its best signal. **Receptions** lists the newest 200, two-way with the map. **Node positions** (the pin) shows where nodes advertise themselves against where they were heard from, and in its third stop every repeater's reach; tap a repeater to keep its reach and dim the rest. **Locate** estimates where one sender transmits from, with a heatmap and the loudest reception. **Export** makes a Repeaters heard card of the view. **On the road now** lists the drivers whose page uploaded in the last 10 minutes; the target button flies there. **View as** shows exactly what one driver, or a group's members together, would see. The map's settings are in the address, so a link opens the same map. Channels, brokers and the RSSI calibration are in **Settings > Wardrive**.

**Reports**: lists every driver's drives (a drive runs from Start driving to Stop driving on the wardrive page; a pause of more than 10 minutes starts a new one). Rename a drive, give it notes, split it at a time, merge drives of one radio, or delete one (it goes from RTFM-EV; the collectors keep what they got). Narrow the list by user, group, radio and window, tick drives, and the report below covers them (or, with none ticked, everything the filters show): what was driven, how well the area is covered (hexagon cells, pick 720 to 40 m), where coverage is weak or missing (the cells to point at when asking for a node), and which nodes are heard where and how well. Make a share card (Drive, Coverage, Weak spots; **Frame the map** sets the view it is drawn on) or export the receptions, the cells, the map data (GeoJSON) or the tracks (GPX); a file from a report that was cut short has `-truncated` in its name. Changing a filter clears the ticked drives. Drivers have the same on the page, in the Drives and Reports tabs, for what their visibility shows.

**Drivers**: every driver with what they may see (own data, their groups, or everyone), Disabled, Delete, their radios and groups, when they last logged in, **Set password** (RTFM-EV sends no mail, so this is the reset; their sessions end), **View the map as** them, and the audit log of logins, account changes and drive edits.

### Fleet

The asset register: one row per device you keep track of, with what only you know about it. That is your own label, the organisation serial, the hardware serial, model, role, Wi-Fi and Bluetooth MAC address, who it is assigned to, the site, a status and notes. The status is one of **In stock**, **Deployed**, **Maintenance**, **Lost**, **Stolen** or **Retired**. Nothing on this page uses the radio.

An asset can carry the public key of a node. When a contact has that key, the row shows the node's name and when it was last seen, and the asset's page shows its type and position under **On the mesh**. Those values come from the contact and are not copied, so they are always current. The key is optional: you can register a device that is still in a box, or enter the key of a node that has not been heard yet.

**Add asset** opens an empty form. An asset needs at least a label, an organisation serial or a public key. **Add my owned nodes** appears when nodes whose owner is this radio are not in the register yet, and adds them as **Deployed**. On a contact page, **Add to fleet** does the same for that one node and **Open fleet record** opens its asset. Search looks through every field, the status list narrows the table, and a column heading sorts it. **Export CSV** and **Export JSON** save the rows that are shown.

On an asset's page, **Save** stores only what you changed. **Delete asset** asks for a second click; it removes the asset and leaves the contact alone. Deleting a contact does not remove its asset either. With more than one radio, each radio has its own register.

**Log.** Every asset has a log. Pick the kind of entry (maintenance, failure, placement, holder, firmware or note), the time, what happened, and optionally who did it and details, then **Add entry**. The log lists newest first; the **Newest first / Oldest first** switch above it turns that around. When you save a new status or a new name under **Assigned to**, the app writes that change to the log itself, with the old and the new value. The list shows the date of the last maintenance entry.

**What the node reported.** For an asset with a public key, **On the mesh** also shows the battery voltage and temperature of the newest stored telemetry and the firmware version the node last reported, with where that came from: the repeater's owner pane, an SNMP poll, or the connected radio itself. The page never asks a node for this. A node shows no battery until it is on one of the tracked telemetry lists, and no firmware until its owner pane was fetched or SNMP is set up.

**Needs attention.** A warning sign in the list marks an asset that is lost or stolen, and a deployed asset whose node was not seen for longer than the limit, whose battery reading is under the limit, or that reports a firmware other than its **Target firmware**. Tick **Needs attention** to see only those. The two limits are under **Attention rules** (48 hours and 3.5 volts to start with). For a lost or stolen device the asset page lists the last known positions of the node.

**Key vault.** This part only exists when the server was started with the vault switched on (see the advanced README); otherwise you will not see it. It stores private keys and passwords of your assets, encrypted. The first time you set a passphrase: it cannot be recovered, so without it the stored secrets are lost. After that you unlock with it, and the vault locks again after 15 minutes without use and when the server restarts. On an asset's page you store a secret with a kind, a label and the value. The list shows kind, label and date only. **Reveal** shows one value and **Hide** removes it from the screen again; every reveal is written to the audit log. An asset that still has secrets cannot be deleted. Under **Key vault** on the Fleet page you can lock the vault, change the passphrase, **Export** all secrets to a file encrypted under a passphrase of its own, **Import** such a file, and read the audit log. Use the vault over HTTPS only: the page warns you when it is not.

**Generate a key.** For an asset without a public key, the vault section offers a new keypair. You may give the first hex characters you want (up to four) and choose that the first two bytes, or the first byte, are not used by any node you know. The private key goes into the vault and the public key onto the asset. Nothing is sent to a radio: to put the key on a device, reveal it and enter it there yourself.

**Configs.** An asset's page keeps the config files of that device. **Import** takes the file the Dutch MeshCore toolbox saves on its USB config page for a repeater or room server, or the config file of **Settings > Radio** for a companion. Choose whether it is what the device had (**Read from the device**) or what it should have (**Wanted**), and add the role, the firmware version and a label if you like. The app picks a profile from the file (stock firmware, DMC repeater, DMC observer or companion); you can correct it. Every import is a new entry, so the list is also the history. A repeater or room server on a USB cable can also be read and set from here: see **USB cable** below.

A stored config never holds a secret. The private key, passwords, tokens and keys in a file are taken out when you import it. With the key vault unlocked they go into the vault, and the config shows **Secret, in the vault** in their place. With the vault off or locked they are not kept, and the page tells you how many were left out: unlock the vault and import the file again to keep them. When the asset has a public key and the private key in the file belongs to another one, the file is refused.

**View** shows a config by section. **Compare** lists what differs from another config of the same asset; secrets are compared by their vault entry and never shown. **Export** saves the file again without its secrets, under the name the toolbox uses. **Export with secrets** is there while the vault is unlocked, asks for a second click and is written to the audit log; that file holds the secrets as plain text. Deleting a config leaves its secrets in the vault. Deleting an asset removes its configs with it.

**What the node reported.** An opened config also shows where it differs from what its node last reported. The app looks at what it already has stored for the node with the asset's public key: the repeater panes you opened for it (**Node Info**, **Radio Settings**, **Advert Intervals**, **Owner Info**, **Regions**) and its SNMP polls. It compares the name, the position, the radio values, TX power, airtime factor, repeat, flood max, the advert intervals, the owner info and the home region, and lists each difference with the pane it came from and when that was stored. Settings without a stored value are named, so you can see which pane to open. Nothing is asked of the node here, so a stored value can be older than the node's current setting. A companion's file and an asset without a public key have nothing to compare with.

**Config templates.** **Save as template** on an opened config makes a template from it without the name, the position and the secrets. **Config templates** on the Fleet page lists them. A template has a document (JSON) and variables. Write `{{name}}` in the document where a variable goes; `{{asset.label}}`, `{{asset.org_serial}}` and `{{asset.site_name}}` are always there. A variable is text, a number, or yes or no, and can have a default. A template never holds a secret: leave such a key empty or write `{"$secret": null}`. Back on an asset's page, **Create from a template** asks for the variables and stores the result as a **Wanted** config.

**USB cable.** At the end of the Configs block, **Connect a device** opens a repeater or room server that is plugged into this PC by USB. This needs Chrome or Edge, and the app opened as `http://localhost:8000` on that PC (or over HTTPS); close the toolbox or any other program that uses the port. **Read the device** shows its name, role, firmware, board and public key, and whether it is this asset. **Store as a snapshot** keeps its settings as a config, with the secrets in the vault as for an imported file. An asset without a public key can take the device's when you tick that. To apply a config, pick it and press **Read the device and show the changes**: the app reads the device again and lists every difference, every command in order, and what it leaves out and why. Writing the private key and changing the radio (frequency, bandwidth, SF, CR) each need their own tick, which is off every time. Nothing is sent until you tick that you checked the commands and press **Send**. The commands go one at a time, each setting is read back, and the apply stops at the first answer that is not as expected. The result is written to the asset's log. The app never sends `erase` or `reboot` and does not change the region tree; restart the device yourself when a setting needs it. Nothing here goes over the radio of this app. Try it on a spare device first, not on the radio the app runs on.

**Onboard a device.** On the Fleet page, **Onboard a device** takes a repeater or room server on the USB cable through all of this in one flow. After **Read the device** it finds the asset with the same public key, or offers to create one with the device's name, role and board. A new asset can keep the device's own key, or get a new key made in the key vault (the vault must be unlocked). Then: store the current settings as a "before" snapshot (not with a new key, because those belong to the old key), choose a template and fill in its variables, apply the wanted config with the same preview, ticks and confirm as above, **Read the device again and compare**, store the result, and **Finish** sets the status (deployed or in stock) and writes an entry in the asset's log. With a new key, tick **Also write the private key** at the apply; the device is the new asset only after you restart it, so compare again after the restart.

**Web config (LAN).** A DMC observer can also be read and set over its web config on your LAN, from **Web config (LAN)** at the end of the Configs block. Store the node's admin password in the key vault first (kind **Admin password**) and keep the vault unlocked. Type the node's LAN address. If the web config is not running, **Start web config (over the radio)** sends that one command to the node over the radio, only after a second click; log in to the node on its repeater page first. On an observer without Wi-Fi settings this opens its setup access point instead, which has no login. **Read over the LAN** shows the node and can store what the web config shows as a snapshot; that is not a full backup, because the web config hides some settings. Applying works as over the cable: every change and every command first, a confirm, then one command at a time, each read back. The private key and the guest password are never set over the LAN. **Stop web config** when you are done: on the LAN it keeps running until stopped. The web config uses plain HTTP, so the admin password crosses your LAN unencrypted.

### Packets

One page with three tabs: **Live feed**, **History** and **Analyze**. The open tab is part of the address (`#packets`, `#packets/history`, `#packets/analyze`); the old links `#raw`, `#packet-history` and `#analyze` open their tab. Switching tabs keeps the live packets: the feed shows the same list when you come back.

### Live feed

A live list of every packet the radio hears. It has **Filters** (packet type and path width), pause and resume, autoscroll, oldest or newest first, **Group repeats by content**, a hex filter, **Show Stats**, and an optional sound per packet (Geiger, Sonar or Water drip). Click a packet for its byte-by-byte breakdown. Each packet shows the date and time. Under **Filters**, **Hide malformed** hides channel messages of random characters or from a sender whose clock was never set; your choice is kept in this browser.

With an OpenHop radio a packet also shows the policy rule that decides it, for example **Drop rule** followed by the rule's name, in red for a drop. RTFM-EV works that out from a copy of the node's policy, so it is an indication: the node itself decides, and a rule changed on the node can take a minute to show. The rule is stored with the packet, so the line is still there after a reload and on the History tab. Under **Filters**, **Only packets a policy rule decided** leaves out everything else.

### History

The same kind of list over everything stored in the database. Pick 1, 3, 6, 12 or 24 hours or a date range, then **Load older** to page back. Filter by payload type, hop width or hex, and search message text, sender or channel. Select rows and **Export CSV**.

**Export pcapng** saves the selected rows as a capture file for [Wireshark](https://www.wireshark.org/), to read with the community MeshCore dissector ([aaronb/wireshark-meshcore](https://github.com/aaronb/wireshark-meshcore); install it as that project describes). Each stored packet is one frame, so a packet heard several times is in the file once. Every frame starts with a 6-byte radio header holding the SNR; a packet without a stored SNR gets 0. The packets are in the order they were stored, oldest first, whichever way the list is sorted. RTFM-EV stores times in whole seconds, so packets from the same second show the same time in Wireshark and keep that order. The file uses link type 147 (DLT_USER0), which the dissector uses for now: once MeshCore has an official link type, files made now may need to be exported again. Like the CSV, the file holds the raw packets, adverts and encrypted messages included. Nothing is sent over the radio.

With an OpenHop radio, packets received since the update that added this also show the policy rule that decided them, as in the live feed. The search finds a packet by the name of that rule, **Filters** has **Only packets a policy rule decided**, and the CSV has a column for the action and one for the rule. A packet heard several times is stored once, with the rule of its first reception. How far back it reaches depends on your data retention settings.

### Packets of LAN observers

**Source** on the Live feed and History picks whose packets show: **My radio** (every time you open the page), **LAN observers** or **Both**. It needs **Read packets** on the LAN Observers page. With **Viewpoints** on there, the switch in the top bar takes the place of **Source**. Rows of an observer have a dashed border and the observer's name. **sent** means the observer transmitted the packet itself, **Also my radio** that your own radio received it too. The filters work on them as well; the search only looks at the name of the observer.

These packets stay in RTFM-EV. You cannot select or export them, and their details have no analyzer links and nothing that shares or sends. They do not count in statistics, Mesh Health, Spam Guard or on the map. A channel message that only an observer heard stays encrypted.

The details of a packet of your own radio get a section **Also reported by** when LAN observers reported the same packet, with hops, RSSI and SNR for each.

### Analyze

Paste a raw packet as hex to see it decoded byte by byte.

### Who heard this

Every packet breakdown (from any tab of Packets or from a message) has a **Who heard this** section. It shows the packet hash, which is the same for every relayed copy of one packet, and a link to the packet's page on each analyzer site you configured with a packet address (Settings > Data and storage).

**Ask** sends that hash to the analyzer set as **Analyzer for route checks and packet lookups** (Settings > Data and storage > External analyzers; meshcore-analyzer.eu by default) and lists the observers there that received the packet, with region, time, RSSI and SNR. That lets you compare your own reception with the rest of the mesh. Nothing is sent until you press the button, and the analyzer gets the hash, not the packet. It only knows what its own observers heard, so an empty answer does not mean nobody heard the packet.

### Mesh Visualizer

A live graph of the nodes your radio heard and the links their packets took. The line at the top says whose view it is and over which period. It is not the whole mesh: two repeaters without a line between them may well hear each other.

A line is drawn only when a packet proves it travelled that hop. Flooded packets do: every repeater adds its code to them. So does the local advert of a node your radio hears itself. Other direct packets and traces carry the route they still have to go, so they are left out, here and in the packet lines of the Node Map. A repeater code can be a single byte that several nodes share, so a line can still end at the wrong node; **(?)** marks a node that is known to be a guess.

- **Rings** puts your radio in the middle and every other node on the ring of its number of hops, over the links in the graph. Nodes stay where they are, also on your next visit in this browser; a new one gets a free place near its neighbours. The outer dashed ring is for nodes with no route to your radio in the graph. **Arrange again** (under **Controls**, **Advanced**) gives every node a new place.
- **Free** is the layout in which nodes push each other away, and **3D** the same as a graph you can turn.
- **Fold companions** shows companions that hang on one repeater as a number at that repeater, like **+5**. The line at the top says how many there are. Tap the repeater and **Show them** opens them, and they stand right behind it. Unfolded they are drawn too, all of them.
- Names are written where there is room: your radio first, then the node you point at or tapped with its neighbours, then the busiest repeaters. Zoom in for more. You can also point at or tap a node without a name.
- **Find a node** finds a node by its name or the start of its key. Choose one (arrow keys and Enter work too) and the graph goes to it: its neighbours keep their colour, the rest is dimmed. A click or tap on a node dims the rest as well. A folded companion is opened first. **Escape**, the cross on the card, or a click beside the graph's nodes steps out.
- The card of a node has links to **Details**, **Link walk**, **Show on map** (when its place is known) and its conversation, and its neighbours can be chosen from it.
- **List** shows the same nodes as a table: name, role, hops, neighbours, packets and last heard. Click a column to sort, choose a name to see it in the graph. It follows the period and the filters of the graph, and folded companions are in it, with the repeater they are folded into. On a phone it takes the place of the graph.
- The graph stays fitted into view until you move it yourself. **Fit** shows all of it again.
- **Packet Feed** opens the packets beside the graph, on a phone in its place.
- **Controls** opens the legend, the time window and the other settings. **Let 'em drift** and **Oooh Big Stretch!** (in **Free** and **3D**) and **Orbit the mesh** (in **3D**) are under **Advanced**.
- Every kind of node has a shape: your radio is a dot in a ring, a repeater a circle, a companion a square, a room server a diamond, a sensor a triangle. An open ring is a node that is not known, or a guess. The colors are those of the Node Map and the charts, follow your theme and colorblind mode, and are in the legend under **Controls**.
- Point at a node or tap it for its card.
- **Clear & reset** empties the graph. While the page stays open, only what is heard after that is drawn.

**Live** draws the packets this page has. **1 h**, **24 h**, **7 d** and **30 d** draw every link RTFM-EV stored over that period, and new packets light up on top of it. The page remembers your choice.

- A thicker line was used by more packets. How many is in the legend, and it follows how busy your own mesh is.
- A fainter line was last heard longer ago.
- A dashed line is a guess, also in Live: the link was used, but a repeater code in it fits several nodes, or only a node that does not relay.
- **Seen at least** hides the links that fewer packets used. A link seen once is more often a mistake than one seen many times.
- Above 400 nodes only the busiest are drawn, and the line at the top says how many are left out.
- It is what your own radio heard, also when you look through a LAN observer elsewhere in the app. How far back it goes depends on how long the link history is kept.

**Play back** plays the stored packets of the last 1, 3, 12 or 24 hours. It starts when you press it, and **Close playback** returns to the period you had chosen.

- Every node of that time is in the graph from the start and keeps its place. A line appears when a packet used that link, and goes when no packet used it for a while: 10 minutes when you play 1 hour, 15 for 3 hours, 30 for 12 and 60 for 24. The text on the bar says what the lines stand for.
- Drag the time bar, or use the arrow keys on it. **Space** plays and pauses. **10x** to **900x** is how many times faster than it happened; at the highest speeds not every packet gets a dot.
- A hatched part of the bar is a time in which the app was not listening. Playing jumps over it, and the graph is covered when you go there yourself: it is not a quiet mesh. Without statistics from your radio the app cannot tell the two apart, and then it says that nothing was recorded.
- **Stored from** is where the stored packets begin. They are kept 2 days by default (**Relay receptions (Mesh Health)** under **Data retention**).
- Events from your event log stand on the bar, with their name and time below it. Press one to go to that moment. Categories you do not show on graphs are left out.
- **Seen at least**, the list and the card of a node are about the whole time that is played. It is what your own radio heard, only from flooded packets, and nothing is sent.

When your device asks for reduced motion nothing drifts or orbits, and a link lights up instead of a dot moving along it.

### Trace

Build a loop of repeaters and trace it back to your radio. Search repeaters by name or key and add them in the order to traverse, or add a custom hop as a 1, 2 or 4 byte prefix. Then **Send trace**. Results show the SNR per hop and a small map. This transmits over RF.

The **Antenna test** tab compares antennas on your radio. Enter the antenna's name, pick the nodes (repeaters and room servers your radio heard directly are already ticked), and press **Start test**. Each node gets a few direct traces, one at a time. For each trace RTFM-EV notes how well the node heard you (TX) and how well you heard it back (RX); no answer counts as a missed reply. The finished run is saved with a report: nodes that replied, reply rate, average TX and RX SNR, and a table per node. Swap the antenna, run again with the same nodes, then tick two or more saved runs to compare them side by side. This transmits over RF, and leaving the Trace page stops a running test.

The **Records** tab keeps your best traces that came home, on six cards: longest distance, farthest node, longest single leg, most hops, the weakest link that still worked, and the largest loop. Every completed trace counts by itself, also those of the antenna test and a direct trace from a chat. A trace where the position of your radio or of a hop is not known (a custom prefix never has one) is left out of the four cards that measure distance or area. A trace that uses a link twice in the same direction does not count for longest distance, most hops and largest loop. On a tie the oldest trace keeps the record. **Show on map** draws the trace; the bin deletes it, and the next best takes over. Nothing is sent from this tab.

### Message Search

Full-text search across direct and channel messages. Use `user:` or `channel:` to narrow results (put names with spaces in quotes). `region:` filters by the region a message was sent with: a region name, `region:none` for messages sent without a region, or `region:unknown` for a region this app cannot name. Results are newest first; the **Newest first / Oldest first** switch next to the search box reverses that, also for results beyond the first page. **Sort by** can also order the results by **Conversation** or **Sender** (A to Z or Z to A). Click a result to jump to that message.

### Mentions

Every stored message that mentions you as `@[your radio name]`, in channels and DMs, newest first by default. The **Newest first / Oldest first** switch at the top reverses that, and **Load more results** goes on in the chosen order. **Sort by** can also order by **Conversation** or **Sender** (A to Z or Z to A). The choices are kept per list in this browser. It hides what the chat hides (blocked senders, bots when hidden, hidden hop widths and SFs, malformed and spam messages when hidden). Click a mention to jump to it; **Load more results** goes further back and the refresh button reads the list again.

### Bookmarks

Every message you bookmarked, newest bookmark first by default. The **Newest first / Oldest first** switch at the top reverses that, also in a chat's **Bookmarked only** view (each has its own choice, kept in this browser). **Sort by** picks **Bookmarked** (when you bookmarked it), **Message time**, **Conversation** or **Sender**; the last two run A to Z or Z to A. Bookmark a message with the bookmark button when you hover it; once bookmarked, it shows a bookmark icon and the note button lets you add a short note (up to 500 characters). Here you can click a bookmark to jump to it, edit its note, remove it, or download all bookmarks as **Markdown** or **CSV**. In a chat, **Bookmarked only** in the filter menu shows that chat's bookmarks, also ones far back in history. Data retention never deletes a bookmarked message; deleting the message yourself removes its bookmark. Nothing is sent over the radio.

### Channel Registry

A local catalog of known channels. It is a reference list, not the channels the app monitors. You can add, edit, filter, import and export entries, sync from a remote list, and use **Add to Channels** to start monitoring one. Private entries are never exported. In a channel, the registry icon in the header (or **Edit in Channel Registry** in the channel info panel) opens that channel's entry straight in edit mode, adding it first if it is missing.

**From catalog** opens the community channel catalog ([meshcore-channels](https://github.com/marcelverdult/meshcore-channels), CC0-1.0, public domain). Pick a country (only countries with channels are listed), search on name or description, tick the channels you want and choose **Add to registry**. The list shows 100 channels at a time; **Show more** loads the next 100. Channels already in your registry or channel list are marked. **Add to registry and channels** also adds them to the app's channels, the same way **Add to Channels** does: hashtag channels get the key derived from the name, channels with their own key (marked **own key**) get the key from the catalog. Nothing is sent over the radio. The server loads the catalog from GitHub at most once an hour.

**Source** switches to the **MCCL masterlist** ([MCCL](https://github.com/Elektr0Vodka/MCCL), the list behind the Channel Finder's **Known channels (MCCL)**). It has no countries or descriptions, so there is no country to pick and the registry entries get no country. A hashtag channel in MCCL whose key is not the one derived from its name is left out, because the registry stores names only and the app would use a different key.

### Channel Finder

**Show Channel Finder** opens a panel that tries to find the names of channels you have no key for, using wordlists and brute force on your GPU. **Wordlists** picks which lists are used, in any combination: English, Dutch, **Known channels (MCCL)** (a short list of channel names seen on the mesh, on by default) and lists you upload. It is fastest with WebGPU (for example Chrome or Edge 113 or newer, and HTTPS when you are not on `localhost`); without WebGPU it searches on CPU workers instead, which is much slower. Found channels can decrypt stored packets.

**Performance** (folded away until you open it) sets how the finder uses your computer. The settings are remembered in this browser and apply to the next search:

- **GPU**: **Auto** (the default) uses the GPU when the browser has WebGPU and CPU workers when it does not. **Off (CPU only)** always uses CPU workers.
- **GPU intensity**: how long each GPU batch may run. **Light** (0.25 s) keeps the screen smooth, **Normal** (1 s) is the default, **Turbo** (10 s, the former Turbo mode) is fastest but can make the computer stutter. A change applies from the next packet, also while searching.
- **CPU workers**: how many background threads search on the CPU. **Auto** uses one fewer than the logical cores your browser reports. Only used when the finder runs on the CPU.
- **Reset to defaults** puts all three back. GPU and CPU workers are locked while the finder searches. While it runs, the progress line shows what it runs on and the keys per second.

**Learn from chat** builds wordlists from the words people use in channel chat. It only reads stored messages: no direct messages, none of your own, and nothing is sent on the radio. A word is kept when it can be a hashtag channel name (lowercase `a-z`, `0-9` and `-`, 2 to 30 characters; accented letters are converted, so `zürich` becomes `zurich`) and none of your uploaded or learned wordlists holds it yet. Messages a filter flagged teach nothing: spam, repeats, malformed messages, hidden names, listed bots and senders you blocked are skipped, for words and for `#channel` mentions. Live learning reads a message a few minutes after it arrived, so a flag that follows shortly is seen; one that comes later does not take a word back. It takes at most 300 new words per hour, and 300 new `#channel` names for each hour of chat, the most used first, and the review list holds at most 5000 words; a word that did not fit is taken when it is used again. At most 5000 different `#channel` names are counted in all: once that many are there, names already counted keep counting and new ones are not added.

- **Live learning** (off by default) learns from chat as it comes in. Choose what happens to a new word: **hold it for review** or **add it straight to the wordlist**. Words go into the list you pick, or a new **From chat** list. **Never learn from these channels** starts with `#coredrive` and `#wardrive`; add your own.
- **Review** lists held words with how many messages used them. Pick words and add them to a list, or reject them so they are not offered again.
- **Scan stored chat** reads the last 24 hours, 7 days, 30 days or all stored chat once and lists new words to pick from. Nothing is saved until you add words.
- **#channel mentions** counts every `#name` mentioned in channel chat (on by default, also stored chat from before), shows which are channels you already have and which are not found yet, and the last message on hover. **Mentioned #channels** under **Wordlists** feeds these names to the finder.

**Wordlists** lists every list the finder can use, with how many words it has: switch each on or off (or **All on** / **All off**), move it up or down (lists are tried top to bottom, and the first match wins), view its words, search and download them, or download all words in use. Your own lists (uploaded or from Learn from chat) can be edited: add words, remove the ones you tick, or delete the list.

**Search methods** sets how each packet is searched, separately for **live** packets (arriving while the finder is open) and **stored** packets (from a historical scan): **Wordlists** on or off, word pairs, and **Name guess** (every name of the chosen minimum to maximum length; each extra character takes about 37 times longer). **Found message may be this many days older than the packet** (default 30) stops wrong keys that happen to decrypt to old-looking text. With name guess off, **Retry failed at n+1** skips those packets.

**Historical scan** searches group messages already stored in the database that could not be decrypted, so channels used in the past can be found. Pick how far back to look (default everything stored), how many per channel hash per round (the first byte of a channel key; default 8, newest first, busiest hashes first) and the most per round (default 2048, one round over all 256 hashes), then **Start historical scan** and **Find Channels**. When the finder has worked through a round, the next round takes the next newest untried messages, until every stored message in the range was tried; **Stop historical scan** ends it and takes the waiting ones out of the queue. Live packets go first. Packets of channels you already have are decrypted and never come back, so a second channel with the same hash is not missed. A found channel decrypts its other stored messages when **Decrypt historical packets if key found** is on, and the queue skips stored packets decrypted that way. It only reads stored packets; nothing is sent on the radio.

**Pop out** opens the finder in its own window, so it keeps searching when you switch pages, reload or close the main tab. The finder in the main tab then shows that the window is open and does not search itself; **Show window** brings it to the front. The window makes no sounds or notifications. Browsers slow down hidden windows, so keep the finder window visible (not minimised) for full speed.

**Hide words the finder already has** also leaves out the English and Dutch lists, which live in the browser. The live learner cannot check those, so with **add straight to the wordlist** common words can end up in the list too.

### Knowledge Base

Your own list of handy links, grouped by category. **Add link** creates a new one; the X removes a link from the Knowledge Base but keeps it in Settings > About and links > Links and external tools > Links. There, the book icon on any link (built-in or your own) adds it to or removes it from the Knowledge Base.

### User Guide

This page. Open it from Tools or with the `#manual` address. It follows the interface language. Click a heading in the contents list to jump to that section.

<!-- id: settings -->

## Settings

Open Settings with the button in the top bar (with an MCEU theme: at the bottom of the sidebar or the phone menu). The sections are grouped by task; on a phone each section expands in place.

- **Search settings** (at the top) finds a setting by its name or description, in the language you use, across all sections. Pick a result to open its section at that setting.
- A badge next to each group says where it is kept: **This browser** (only this browser), **Server** (every browser that opens the app) or **Radio** (the connected radio).
- Next to the search field, **Saving...**, **Saved** or **Save failed** shows the state of changes that save themselves. Buttons such as **Save radio config** still save their own card.
- Leaving a section with edits that are not saved yet (any settings form with its own **Save** button that you changed but did not save) asks first: **Keep editing** or **Discard changes**.
- Old links to the earlier sections (`#settings/local`, `#settings/radio-app`, `#settings/fanout`, `#settings/database`, `#settings/handy-info`) still work and open the section that holds that content now.

### Radio

- **Identity:** radio name, private key (write only) and your `meshcore://` contact link.
- **Radio parameters:** preset, frequency, bandwidth, spreading factor, coding rate, TX power and path hash mode (1, 2 or 3 bytes per hop, when the firmware supports it).
- **Location**, telemetry sharing, and **Advertising & discovery** (advert interval and buttons to send an advert).
- **Messaging:** extra ACKs, **Auto-resend unheard channel messages** and the default flood scope.
- Known regions for decoding region-scoped packets, including **Load Dutch scopes**.
- **From community catalog** (under Known Regions) opens the community region catalog ([meshcore-regions](https://github.com/marcelverdult/meshcore-regions), CC0-1.0, public domain). Pick a country, search on code or name, open branches of the tree and tick the codes you want, then choose **Add to known regions**. The code (for example `nl-nh-ams`) is the region name that goes into the list; the text next to it is only a label. Codes already in the list are marked **Known**, and nothing is removed. The catalog lists every code anyone registered, so many are not used on air. Adding one that nobody uses is harmless: no packet matches it. Nothing is sent over the radio. The server loads the catalog from GitHub at most once an hour.
- **Max contacts on radio**, **Export config** and **Import & reboot**.
- **Show mention ticker** and **Auto-add mentioned channels to registry**.
- On meshcomod (DMC-EV) firmware, a **Meshcomod (DMC-EV)** panel with CAD and GPS controls. Builds with the receive filter add a **Companion receive filter** card: filter settings, sender and text rules, blocked path prefixes, hidden-message counters with a history chart, and a per-radio backup you can restore after a flash. It runs on the radio and never transmits.
- meshcomod also lists a **Meshcomod** contact. Its chat is your radio's own command line: what you send there (`help`, `status`, `wifi scan`, `wifi status`, `tcp on`/`off`, `ble on`/`off`, `ota check` and more) runs on the radio and never goes out over LoRa, and the radio answers in the same chat. Buttons above the chat put a common command in the message box. Commands that restart the radio or can cut the app off from it (`reboot`, `bootloader`, `ota update`, `wifi off`, `wifi clear`, `tcp off`, `ble off`) ask first. The command line in **Settings > Radio** and on **My Node** takes these commands too: it sends them to the Meshcomod contact and shows the answer, which also lands in this chat. The chat is not sent to MQTT, Home Assistant or other integrations, and gives no notifications; trace, path discovery, telemetry and the permission switches are hidden for this contact.
- Without a connected radio the **Messaging**, **Advertising & discovery** and OpenHop link blocks stay visible, disabled, with a note that they need a connected radio. The blocks that read the radio itself are left out until one is connected.

### Connection

- **Connection:** Reconnect, and **Disconnect**, which pauses automatic reconnects so another device can use the radio. If you have loadouts, Disconnect offers to load one first. With **Put channels back when disconnecting** on, it also says how many channels are back on the radio, and names the ones that are not.
- **Radios:** every radio that has fed this install, with first and last connect times, also when no radio is connected. The most recently connected one is marked **Current**. A radio marked **Needs an answer** can be answered here (see Swapping radios). For a replaced radio you can change what the newer radio inherits or **Remove replacement link**. Each radio has its own note (**Save note**). Every radio except the current one can be removed with **Remove radio**. You are asked to confirm, and you can tick a box to also delete that radio's battery, noise floor and airtime history. Left unticked, the history is kept without a radio and shows as "Before radio tracking" on My Node. Contacts, messages and packets are not affected.

**Sign-in redirect** (this browser) is for an instance behind a reverse proxy that handles sign-in: when the session has run out, the app goes to the address you enter, or reloads the page when the field is empty.

### Host repeater

RTFM-EV can judge every received packet the way a repeater would. **Shadow mode** counts what would be forwarded or dropped, and never forwards anything. Region gating, an airtime budget that also follows the duty-cycle limit of your band, timing and policy rules are configurable, with live statistics. Live repeating (armed mode) needs the server setting `MESHCORE_HOST_REPEATER_ENABLED=true`, supported firmware, a permitted frequency band and an explicit confirmation. **Disarm (kill switch)** stops it, and it always starts disarmed after a restart. Make sure you are allowed to run a repeater where you are. **Region gating** closes the outer regions while the radio spends more than the threshold (5% by default) of the last minute transmitting, and opens them again one by one when it gets quieter. The **DMC packet filter** matches the DMC repeater firmware: hop and rate limits, a minimum SNR, blocked channels and path prefixes, sender and text rules, a per-node advert window, a message age limit and a **Dry-run** switch that only counts. **More checks** holds six options that are off by default: made-up hops, an airtime gate per neighbour, a loop check, an advert time check, a hop limit for floods without a region, and a channel whitelist with an optional daily limit for channels that are not on it. **Made-up hops** drops channel traffic whose first hops are all on your list. **Fill in the 52 known hashes** adds the ones the spam on the Dutch mesh uses; they belong to real repeaters that had nothing to do with that spam. An ordinary message that really starts at listed repeaters in a row is dropped too, so try the list with **Dry-run** first and remove hashes that routes near you start with. The **Airtime gate** stops forwarding channel traffic and adverts from a neighbour that used up the limit in the past hour. It is separate from this repeater's own airtime budget. The statistics show the airtime per neighbour, also with the gate off: look at that for a few days first. **Show names** shows the hashes in both lists by name where a repeater in your contacts fits. **Reset the filter to its defaults** empties the whole filter, except for your choice under **Always pass traffic from or to**; it is in use after you save. Sender and text rules can use patterns such as `buy|sell` or `Bot[0-9]{2}`; a short explanation is above the rules, and a pattern with a mistake in it is refused when you save. The rules read Public and the **Watched channels**: a `#` channel by its name, a private channel by its key. The key is stored on the server and not shown again. **Allow exceptions** let a sender past the rules on one channel or on all of them. The optional **Neighbor poll** transmits: every 12-336 hours it sends one zero-hop discover and asks each neighbouring repeater for its regions.

**Filter templates**, at the top of the packet filter, are ready-made settings against the spam seen on the Dutch mesh in 2026: three for one kind of spam, four for a kind of place. Choose one to read what it changes and how much ordinary traffic it also stops. **Use this template** only fills in the form, in dry-run unless you untick that; **Save** puts it in use. A template replaces the whole filter except your watched channels, allow exceptions and the bypass for contacts. **Undo template** fills in the filter from before it, also after a save, in the same browser. **Load a template file** takes a file from the Dutch MeshCore toolbox and names the settings it had to skip.

### OpenHop

Only shown when the connected node is an OpenHop node. Set the OpenHop API address and token, then manage its configuration, system, updates, policy and plugins. Actions with real effect ask for confirmation.

### Messages and chat

**Chat display** (this browser): reopen the last conversation, focus the message box, rich payloads, hop width on paths, chat formatting, reply quotes, the SMAZ icon, split messages and location map previews. **Chat parsing** (server): clickable links, link previews (loaded on request), public key detection and coordinate detection. **Replace as you type** (this browser), and the model provider used for **Translate** and unread summaries (server).

**Unread channel summaries** (server, off by default) lets a language model write a short summary when you open a channel with unread messages. **Model provider** is Ollama on your own server, any OpenAI-compatible API (OpenAI, OpenRouter, or your own LM Studio, vLLM or llama.cpp), or the Anthropic API.

- With a hosted provider the unread messages of every channel you open and the messages you translate leave this computer, with sender and channel names, and each request may cost money.
- Nothing is sent until the address and model are filled in and the switch is on. Another provider switches it off again and removes the saved key.
- **API key** is stored on the server and never shown again; a database backup contains it. An address on another server removes it. **Remove key** deletes it.

### Notifications and sound

**Sounds per event** (below), **Distress alerts**, **Node watch** (Web Push switch, and a link to the Watches page with the watched nodes and recent alerts), new node notifications (this browser) and **Web Push notifications** with the devices that receive them.

**Sounds per event** has one row each for **Direct message**, **Mention**, **Channel message**, **Room post**, **Battery low** and **Packet tick**: a switch, a sound and **Test**. The volume and your uploaded sound are shared by all events. The settings count for every browser that opens the app, unless you tick **This device only**.

- A message makes at most one sound, and none for the conversation you are looking at, for blocked senders, for messages your filters hide or for a conversation whose sound you muted (the bell in the chat header).
- **Mention** (on a channel or in a room): **Always, also on muted channels**, **On**, or **Same as a channel message** (the channel or room row then decides). With its switch off, a mention is silent.
- **Battery low** plays once when your own radio drops under the battery warning level (20% unless changed under **Desktop buddy**) and again only after it recovered, or when **Node watch** raises a battery alert for a watched node.
- **Packet tick** plays at most four times a second and stays quiet while the live feed sound or the soundscape plays.
- A browser only plays sound after you have clicked or typed on the page once.

### Contacts and channels

**Tracked repeater telemetry** and **Tracked contact telemetry**, **Contact management** (block new node types; the blocked list, bulk delete and name lookup are on the Contact Manager page, linked from here), **Loadouts** with **Keep channels on the radio** and **Put channels back when disconnecting**, and **Partial node sync**, which matches nodes you only know by prefix against the analyzer directory. You review each match before it is saved as a reversible soft link. Telemetry is collected once per hour, at the **Minute of the hour** set under Tracked Repeater Telemetry. **Automatic** takes a minute from your radio's key; give nodes that are near each other different minutes so their requests are not on air at the same time.

### Protection

The **Spam Guard** switch and **Hide spam in chat**, the **Bot lists** link, **Hide by name pattern** and **Malformed: sender clock ahead**. All are kept on the server.

**Add the persona names**, under Hide by name pattern, puts the six name families of the 2026 spam in the list. Save the patterns and tick **Hide messages from matching names** to use them; **Remove the persona names** takes them out again. It only hides messages for you: they are still forwarded. A pattern that could take very long to check, such as `(a+)+` or `.*.*.*.*`, is refused when you save it.

### Bot lists

A bot list names known bots: an exact sender name, with an optional public key and note. The lists are on the **Bot lists** tab of the Spam Guard page (Tools). They work without Spam Guard: with Spam Guard off, **Settings > Protection > Bot lists > Open bot lists** opens the page with only that tab.

- **Enable** a list and its senders get a **Bot** marker in chat. A name is matched as it reads, capitals included, so a person who uses the same name is marked too. **Never a bot** takes a name out, whichever list names it.
- **Hide bots** (there, or in the chat filter menu) hides listed senders in chat and keeps them out of unread counts, mentions and notifications. Search still shows them.
- **New list** makes a list of your own and **Names** opens it for editing. In chat, the actions of a message offer **Add to bot list** and, for a listed name, **Not a bot**.
- **Export** writes a list to a file. **Import file** stores such a file as a new list of your own, switched off, so you can read it before you enable it.
- **Subscribe to URL** takes the `https` address of a list file. It shows the list before storing it, keeps it read-only and switched off, and refreshes it once a day; **Refresh now** does that at once. The host of the list sees your internet address on each refresh. A refresh that fails keeps the names you have and shows why.
- One list ships with RTFM-EV. It is read-only and off until you enable it.
- **Block forwards** (per list, off by default) stops your repeater relaying channel messages from the names on that list. It works through Spam Guard: only in **Protect**, on its protected channels, and on air only while the host repeater is armed or the rules are on the OpenHop node. The line under the switch says **Active on N channels**, or what it is waiting for.
- Names that a refresh adds to a subscription are marked in chat at once, but your repeater only stops relaying them after you confirm them. The list then shows **N new names to review**, with **Confirm**, **Confirm all** and **Not a bot**. Switching Block forwards on for a subscription first shows its names.

Block forwards only stops your own repeater: other repeaters still relay the message, and it still arrives at your node. It covers channel messages only, because a repeater cannot see who sent a direct message. Anyone who posts under a listed name is stopped too.

### Map and location

The map start view, **Hand-set locations** (off: a contact's hand-set location is used only while the node advertises none; on: it always goes before the advertised one, on the map and in distances, links, reach and TAK Stream; the advertised location stays stored, and your radio, companion apps, wardrive and MCP keep using it), the line of sight elevation source, the **Map tile cache** (see Backup, restore and data retention), the antenna register, **Distance units** and **Coordinate format** (this browser) and the **External analyzer node overlay**.

### Appearance and accessibility

Language, **The same on all your devices** (which settings this browser shares), color theme (including four CRT phosphor themes), the theme editor (**Your themes**) and CRT screen effects, the **Desktop buddy** (after you have used the Windows 95 theme), **Winter**, branding (app name and icon, shared by all devices), a local label banner, **Date & time format**, the status bar (battery display, status dot), relative font size and **Accessibility** (a colourblind mode and a reading font for dyslexia, on top of any theme).

### Integrations

**MQTT and automation** (see Integrations), the **MeshCore TEAM beacon**, the **TAK Stream** and **Companion bridge** status, and the SNMP agent.

**SNMP agent** (off by default) lets a monitoring system such as LibreNMS or Zabbix poll this node over SNMP, with the 22 values of the first observer firmware release. Set the UDP port and your own community; in Docker, publish the port as well. It is read-only and never uses the radio.

### Data and storage

Database overview, storage cleanup, **Data retention**, backup and restore, and sync addresses for the channel registry, the Channel Finder wordlist and external analyzers, including the analyzer asked for route checks and packet lookups.

**New contacts** limits how many new contacts received adverts may create per hour (default 500, `0` for no limit). A node that is left out is added when a later advert of it arrives, and contacts you already have are always updated. **Remove unused contacts that were not heard for 30 days** is off by default; see **Data retention** below for what it never removes. **Auto-decrypt historical DMs** looks for old direct messages when a new contact appears: new contacts are collected for half a minute and searched in one pass, with at least five minutes between passes, and the search waits while more than 30 new contacts arrived in ten minutes. A search you start yourself for a contact runs at once.

### About and links

Version, links to the changelog and bug reports, an update check, **Diagnostics for a bug report** and **Open debug support snapshot**.

**Links and external tools** (formerly Handy Info): **Configure** lists external node analyzers and sync sources. Name resolution for an analyzer only sends one public key per lookup, and only when you press a button. **Links** holds useful reference sites; the book icon on a link shows it in Tools > Knowledge Base.

<!-- id: integrations -->

## Integrations

Open **Settings > Integrations** and choose **Add integration**. Types:

- **Private MQTT:** forward messages to your own broker, raw and/or decrypted. Decrypted messages are sent in plain text, so use a broker you trust.
- **Community MQTT/meshcoretomqtt:** a raw packet feed for community aggregators, so your radio can act as an observer. Regional presets are built in. Under **Publish packets** you can tick the payload types to send (none ticked sends all). Packets heard while the broker cannot be reached are kept (up to the number you set, 500 by default) and sent with the time they were heard once the connection is back. **Show the broker's refusal messages** reads the broker's error topic for your node, for brokers that publish one.
- **Home Assistant MQTT Discovery:** devices and entities appear in Home Assistant automatically: a local radio device, a message event, telemetry sensors for tracked repeaters, and GPS trackers for selected contacts. Repeaters must be tracked for telemetry before they show up in the picker.
- **Webhook:** decrypted messages to a URL, optionally signed.
- **Apprise:** forwards messages to Discord, Telegram, email and many other services. Under the message scope, **Only channel messages that mention me** limits channel alerts to messages with `@[your radio name]`; direct messages are not affected. A URL that fails is retried on its own, and a URL Apprise refuses or cannot deliver to shows as an error on the integration.
- **Amazon SQS:** raw or decrypted packets to a queue.
- **Map upload:** uploads heard repeaters and room servers to map.meshcore.io or a compatible endpoint, with a dry run mode and an optional geofence. An advert is only sent on when its own signature fits, each node at most once an hour, and at most 600 uploads in an hour over all nodes.
- **Observer poll readings:** receive only. Reads the signed repeater telemetry that DMC observer poll firmware publishes over MQTT, checks each signature, and adds the readings to the repeater telemetry history. Nothing is sent over the radio.

Every integration has a **Message scope**: all messages, none, only listed channels and contacts, or all except listed ones.

<!-- id: backup-retention -->

## Backup, restore and data retention

All data lives in one SQLite database (`data/meshcore.db` by default). Manage it under **Settings > Data and storage**.

### Backup

- **Download backup** saves a consistent snapshot to your browser, even while the app is running. The server needs free disk space for one copy of the database (two for the original Remote Terminal download); if there is too little, the app says how much.
- **Also save backups to a server path** writes the same snapshot to a folder on the server. **Back up to server now** runs it immediately.
- **Back up automatically to the server path** writes a backup every N hours and keeps the newest N files. Only automatic backups are rotated.

### Restore

Choose a file, or press **Restore** next to a file under **Backups on the server**. The file is checked and staged, and nothing changes until you restart the server. Until then **Cancel restore** discards it. At the next start the current database is saved as a pre-restore file, and the backup is swapped in. To undo, restore the pre-restore file the same way. A restore replaces everything recorded after the backup was made.

### Data retention

**Data retention** sets how many days each kind of history is kept; `0` keeps it forever. It covers raw packets, messages, adverts, telemetry, link and relay data, device history, noise floor, battery, airtime and advert paths.

- Pruning runs about a minute after start and then on a schedule. **Prune now** runs it immediately.
- Lowering a value deletes older data on the next run. Raising it does not bring deleted data back.
- Pruning a message also deletes its raw packet.
- **Keep everything (analyzer)** sets every limit to 0. **Restore defaults** puts the default limits back.
- **Remove unused contacts that were not heard for 30 days** (Settings > Data and storage > New contacts, off by default) runs with the prune. A contact only goes when nothing shows you used it: it is no favourite, has no message in either direction, no nickname, notes, owner, hand-set location or battery, power or vessel details, no routing override or kept route, is not on the radio or pinned, has no permissions, and is not named in a bot list, node watch, fleet, sensor, SNMP, dashboard or other setting. What was observed about the node goes with it, messages never do, and a later advert adds it again as a new contact.

### Map tile cache and loadouts

- **Map tile cache** (Settings > Map and location, off by default) lets the server cache map tiles you have viewed, so those areas work offline. Esri tiles are never cached.
- **Loadouts** (Contacts and channels) are named groups of channels and contacts. **Load onto radio** only adds, never removes, and reports the result per item. Nothing is transmitted. The app reorganizes the radio again at the next reconnect or full sync, so load a loadout right before you disconnect. With **Keep channels on the radio** on, that only goes for the contacts: loaded channels stay.
- **Keep channels on the radio** (below the loadouts, off by default): RTFM-EV then clears nothing when it connects. The channels are copied and stay on the radio, so other apps keep seeing them. To send, RTFM-EV uses the slot the channel is in, or loads it into a free slot; it never overwrites a channel it did not load for sending itself. When all slots are in use, sending on another channel gives an error. If another app replaces a channel that RTFM-EV had loaded and later puts that same channel back in that slot, RTFM-EV still counts the slot as its own and may reuse it when every slot is full. On a radio with only one channel slot, sending also gives an error after a missed answer, until you connect again. A channel you delete in RTFM-EV stays on the radio and out of the app, until you add it again. A picture that waits on the radio while its slot gets another channel can show up in that channel too. If several apps share the radio and one changes a slot just as you send, the message can go out on that other channel. Do not use this option on a radio that you share with other apps through a TCP proxy: RTFM-EV can then take another app's answer for its own, and a message can go out on another channel. Turning it on or off counts from the next connect. With **Put channels back when disconnecting** on as well, a planned disconnect only removes what RTFM-EV loaded for its own sends.
- **Put channels back when disconnecting** (below the loadouts, off by default): RTFM-EV clears the channel slots of your radio while it is connected, so other apps on the same radio do not see those channels during that time. With this on, it remembers from the next connect what was on the radio, and puts it back in the same slots when you press **Disconnect** or when RTFM-EV shuts down normally. Turning it off also counts from the next connect, also one RTFM-EV makes by itself; the saved list is then dropped, so press **Disconnect** first if you want the channels back on the radio. Under **What goes on the radio** you choose the channels that were on it, a **default loadout** (its channels only), or both. A loadout you load yourself just before disconnecting stays too. A channel that another app puts on the radio in the meantime stays, or goes back too when RTFM-EV needed its slot for a message. A channel you deleted in RTFM-EV does not go back. It cannot work when the Wi-Fi drops, the radio restarts or RTFM-EV crashes: the channels are then kept for the next planned disconnect. On a radio that you share with other apps through a TCP proxy, a channel can get lost from the radio or a message can go out on another channel. On a radio with only one channel slot, sending gives an error after a missed answer, until you connect again. Nothing is transmitted.

<!-- id: troubleshooting -->

## Troubleshooting

**The page is blank or old after an upgrade.** The server serves the built frontend. After updating, rebuild the frontend and refresh the page.

**Messages stay on the radio and never appear.** Start the server with `MESHCORE_ENABLE_MESSAGE_POLL_FALLBACK=true`, which polls the radio every 10 seconds.

**"Some messages may be missing" after a reconnect.** While RTFM-EV is not connected the radio keeps only a few messages (16 on most boards) and drops the oldest channel messages first. The warning shows when the radio's queue was full on connect, so channel messages heard in that time may be lost. Keep the app connected to avoid it.

**Warning that automatic DM acknowledgement may not work for all contacts.** The radio contact table is full or could not be read. Sending and receiving still work. Lower **Max contacts on radio**, or clear the radio's contact table with another MeshCore client and restart.

**MQTT does not connect on Windows.** Start the server with `--loop asyncio:SelectorEventLoop`.

**Channel Finder says WebGPU is not available.** It then searches on CPU workers, which is much slower. For the GPU, use Chrome or Edge 113 or newer, over HTTPS unless you are on `localhost`.

**Web Push does not work.** Push needs HTTPS. For iOS and Safari, set `MESHCORE_VAPID_SUBJECT` to a real `mailto:` address.

**A message shows Failed.** No acknowledgement arrived after all retries. Use **Retry** to send a new copy.

**A node is on air but its last heard time does not move.** Its adverts carry an older time than one received before, usually because a restart set its clock back. Open the contact: **Adverts from this node are being left out** shows both times, and **Accept its adverts again** takes its next advert.

**Reporting a bug.** Under Settings > About and links, **Diagnostics for a bug report** gives one short block with the versions, radio, link, integration counts, database size and error counts. Use **Copy** or **Download**. It holds no secret keys, passwords, positions, messages or contact names.

**Report a bug** in the same card opens a dialog with a category (Bug, Feature request, Question / other), a title, your description and, if ticked, the diagnostics block and the current page. It shows the exact text that **Copy report** copies. **Open issue page** opens a new GitHub issue with only the template and title in the link; paste your report there. Nothing is sent by the app. **Show a Report button in the top bar** (off by default) puts the same dialog one click away. The button is away while something of a LAN observer is on the screen.

Screenshots: pick a file, paste it, or use **Capture screen** (https or localhost only). They stay in the browser until you close the dialog; copy or download them and add them to the issue yourself. A screenshot can show names, messages, keys and positions, and Anonymize does not apply to it.

**Anonymize** is on by default and masks addresses, host names, your account name in file paths and your radio's name and public key. It also applies to the debug support snapshot and its log lines.

For logs, start the server with `MESHCORE_LOG_LEVEL=DEBUG` and use **Open debug support snapshot**. With Anonymize on, its log lines also have channel keys and other long hex strings blanked and contact, nickname and channel names masked, and debug lines from third-party libraries are left out. The app does not write message text to its log. What can still show: names of people who are not in your contacts, old names, names shorter than three characters or that are ordinary words, the first characters of contacts' public keys, and text quoted in an error message. So check what you share.
