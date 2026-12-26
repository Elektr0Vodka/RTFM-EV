# Making a theme

**Settings > Appearance and accessibility > Your themes > New theme** opens the theme editor beside the app (a sheet from the bottom below 1280 px wide). It starts from the theme on the screen and shows every change at once. The User Guide in the app describes the controls ("Your own theme").

## What a theme can change

| Part | Values |
| --- | --- |
| Base | One of the 19 built-in themes. What the theme does not set comes from there, its own details included |
| Versions | Light, dark or both. With both, the theme follows the light or dark setting of the device |
| Colors | 72, in nine groups: page, cards and menus, buttons and accent, messages, status, counters and badges, sidebar, console and code, charts and categories |
| Fonts | Text, headings, and codes and packets: twelve fonts that come with the app or are on the device |
| Shape | Corner radius 0 to 20 px, line width 1 to 4 px, line style, shadows |
| Effects | Scanlines, phosphor glow and screen curvature, as the theme's own start. A switch the user set in Settings goes first |

Colorblind mode and the reading font always go before a theme.

## Contrast

The editor measures the text colors against the colors they are on (WCAG 2) and warns below 4.5:1, or 3:1 for the focus ring and the status dot. It warns only: a theme with a lower contrast can be saved. Built-in themes have pairs below 4.5:1 too, Original for example, so a new theme can start with warnings.

## Where themes are kept

- On the server, in the database of the radio, at most 40. Every browser of the install can pick them.
- Which theme is shown is a [shared setting](interface-and-settings.md#the-same-on-all-your-devices) with **This device only**, as for the built-in themes.
- Unsaved work stays in the browser it was made in.

There are no user accounts, so everybody who can open the app can change and delete these themes.

## The way back

Open the app with `?theme=reset` before the `#`, for example `http://<server>:8000/?theme=reset`. This browser then has the **Original** theme for itself, also where a new install started with an MCEU theme; other browsers do not change.

## What a theme cannot do

A theme is data, not CSS. It holds colors as `#rrggbb`, numbers within limits and names from fixed lists, at most 32 KB. The browser and the server check every value before it is used, and refuse a theme with a wrong one. A theme cannot hold CSS, an address, a font or a picture, so it cannot make the app ask another server for anything.
