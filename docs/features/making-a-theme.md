# Making a theme

**Settings > Appearance and accessibility > Your themes > New theme** opens the theme editor beside the app (a sheet from the bottom below 1280 px wide). It starts from the theme on the screen and shows every change at once. The User Guide in the app describes the controls ("Your own theme").

## What a theme can change

| Part | Values |
| --- | --- |
| Base | One of the 19 built-in themes. What the theme does not set comes from there, its own details included |
| Versions | Light, dark or both. With both, the theme follows the light or dark setting of the device. Fonts, shape and effects count for both; the page layout comes from the base, so a light MCEU version with a dark CRT version also changes the layout when the device switches |
| Colors | 100, in twelve groups: page, cards and menus, buttons and accent, messages, status, counters and badges, sidebar, console and code, categories, charts, packet types, node types |
| Fonts | Text, headings, and codes and packets: twelve fonts that come with the app or are on the device |
| Shape | Corner radius 0 to 20 px, line width 1 to 4 px, line style, shadows |
| Effects | Scanlines, phosphor glow, screen curvature and flicker, as the theme's own start. An effect the theme does not name is as in its base. A switch the user set in Settings goes first |

Colorblind mode and the reading font always go before a theme.

## Charts, packet types and node types

These three groups of the editor show an example above their colors: a chart, packets over time, or nodes. The app behind the editor changes too, open charts and maps included.

- **Charts**: eight colors, for the first eight series of a chart in their order. A chart with one series has a fixed one of them (battery is another color than noise floor). Series after the eighth keep the color of the app.
- **Packet types**: one color per type, wherever a chart or a list shows packets by type, for the lights of the soundscape that stand for a type, and for the packets that move in the Mesh Visualizer and over the Node Map. A type that the app does not know yet keeps a color of its own.
- **Node types**: companion, repeater, room server and sensor are the ring of a node on the Node Map and in its legend, the avatar ring under an MCEU theme, and the nodes of the Mesh Visualizer. Own radio is your radio in the Mesh Visualizer, and its dot on the small map with the neighbors of a repeater.

A color that a theme does not set stays what it was: in most charts the matching color of **Categories**, in packet lists the color of the app, for nodes that of the theme it builds on. No built-in theme sets any of them.

Goes before a theme: the palette of colorblind mode, a node color that was picked in the legend of the Node Map, and the color of an event mark. On its black stage the soundscape uses its own color for a type when the theme's cannot be seen there. The Mesh Visualizer does the same on the page background, for packets and nodes, below 3:1, and the Node Map for its packets, on a light or a dark basemap.

Does not follow a theme yet: what is drawn on the Node Map apart from the node rings and the packets that move (routes, signal, hops), Wardrive, line of sight and the cockpit. Colors with a meaning, such as errors, follow **Status** or **Categories**.

## Contrast

The editor measures the text colors against the colors they are on (WCAG 2) and warns below 4.5:1, or 3:1 for the focus ring and the status dot. The numbers are for the colors as the theme has them, also where the app shows another one (below). Built-in themes have pairs below 4.5:1 too, Original for example. Those are in the list, but the count and the warning signs are only for pairs that your colors made worse than in the built-in theme.

The colors of charts, packet types and nodes are measured against cards, with 3:1 as the minimum. The editor also compares them with each other, within their group, as everybody sees them and as people with each of the three kinds of color blindness do. Two that are hard to tell apart (a difference below 10 in CIEDE2000, and for those readers less than in the built-in theme) are listed at the top of the **Contrast** tab and in the preview of an import. This is only a warning, and only for colors that the theme sets itself.

A theme with a lower contrast can be saved. The editor asks once more when text that has to stay readable is below 3:1 in your colors and other browsers get the theme: when it becomes the shared one, and when you change a stored theme, which another browser may have chosen for itself (the app cannot see that).

Some text stays readable whatever a theme says, because one shared theme is what every browser shows: the text of pages, windows and chat messages, error and warning text, and the text on the distress banner, in error messages and on buttons, also while the pointer is on one. Below 3:1 the app shows the shade that is easiest to read there, at 4.5:1 where one exists. Text that can be read is left as it is, and so is a weak color pair of the built-in theme that yours does not touch (white on the green Send button of Paper Grove is 3.3:1, for example). The theme itself is not changed, and the **Contrast** tab names the colors this happens to. The same goes for status text, packet badges and chat markup, which are mixed from other colors, and for the colors of colorblind mode on the cards of the theme.

Cards have the text color of the page. A dark page with white cards therefore ends with one shade that can be read on both, about 4:1. The app does not look at text in see-through boxes, such as notes, the boxes in Path Discovery and in the routing window, labels and rows under the pointer. Status text in a box of its own color ("Connected" in green on green) is looked at, but gives way when the page, the cards and the menus are not all dark or all light. Of the red boxes only the notice on a blocked contact is certain. When a theme mixes dark and light colors, also when only **Quiet area** differs, such text can become unreadable. For the best contrast, keep the page, the cards and the menus of one version all dark or all light.

## Sharing a theme

**Share**, behind every theme under **Your themes**, makes three things from it, all in the browser:

| | For | Notes |
| --- | --- | --- |
| File (`theme-<name>.json`) | everybody | Can be read and changed with a text editor |
| Text code (`RTFMTHEME1:...`) | a chat, a forum, a mail | The same theme, packed small. Line breaks in it do no harm |
| QR code | a screen beside a phone | Only for a text code of at most 1200 characters; a theme that sets every color in a light and a dark version is longer |

They hold the theme with its name, author and description, and nothing about your install. There is no link, because every install has its own address, and the app does not offer to send a theme over the mesh: it is too long for a message.

## Importing a theme

**Your themes > Import** takes a pasted text code (or the text of a file), a file, a QR code in front of the camera, or a picture of one. The camera needs HTTPS or localhost; a picture always works.

You see the theme before anything happens:

- Name, author and description. Whoever sent the theme wrote them, so they prove nothing.
- For the light and the dark version: the colors, a sample of text on them, an example of its charts, packets and nodes when it has colors for those, the built-in theme it builds on, and the color pairs that are harder to read or to tell apart than there. This only warns; a theme with low contrast can be used.
- What this version of the app does not know and left out. A theme that builds on a theme this version does not know gets **Light** or **Original** under it, by the page color in the file.

**Try it** puts the theme on this page and asks **Keep this theme?** in fixed colors that no theme changes. **Keep** stores it on the server and picks it, for every browser that follows the shared theme too, unless this one has **This device only** ticked. **Go back**, Escape, or 15 seconds without an answer bring back the theme from before. Until **Keep** the theme is stored nowhere, not in this browser either: a reload or closing the tab ends it, and other browsers never see it. If it cannot be stored, for example because there are 40 themes already, the page goes back too and says why.

**Open in the editor** opens it as a new theme that is not stored until **Save and use**.

## Where themes are kept

- On the server, in the database of the radio, at most 40. Every browser of the install can pick them.
- Which theme is shown is a [shared setting](interface-and-settings.md#the-same-on-all-your-devices) with **This device only**, as for the built-in themes.
- Unsaved work stays in the browser it was made in, for each tab its own (the last five). A new tab goes on with the last one of a tab that was closed, and leaves the work of an open tab alone.
- The name, author and description are plain text on one line; a line break becomes a space. A file or a copy can bring the last two along; the editor shows them under **Author and description**.
- Two browsers can change the same theme. The second one to save gets a new theme with "(copy)" behind its name, so no work is lost.
- Deleting a theme gives everybody who uses it the built-in theme it builds on. One with a light and a dark version on different themes leaves **OS Light/Dark Mode**, or **MCEU Light/Dark** when both are MCEU themes, so nobody goes from light to dark.
- A stored theme that this version of the app cannot read, for example after going back to an older version, stays in the list and can be deleted.

There are no user accounts, so everybody who can open the app can change and delete these themes.

## The way back

Open the app with `?theme=reset` before the `#`, for example `http://<server>:8000/?theme=reset`. This browser then has the **Original** theme for itself, also where a new install started with an MCEU theme; other browsers do not change. **Your themes** says so too. An imported theme that is only being tried is gone after any reload.

The editor itself has its own colors, which no theme changes, so a theme can also be put right with it.

## What a theme cannot do

A theme is data, not CSS. It holds colors as `#rrggbb`, numbers within limits and names from fixed lists, at most 32 KB and eight levels deep. A text code is counted while it is unpacked, so a small one cannot fill the memory. The browser and the server check every value before it is used, by the same rules. A value of the wrong kind refuses the theme; a name or number that this version does not know is left out, so a theme from a newer version still opens. A version from before the colors of charts, packet types and node types opens a theme that has them without those colors, and lists them. A theme cannot have the name of a built-in one; a name that only looks like one is possible, so a name says nothing about where a theme comes from. A theme cannot hold CSS, an address, a font or a picture, so it cannot make the app ask another server for anything.
