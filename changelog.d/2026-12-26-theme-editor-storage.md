## Update 2026-12-26 (theme editor, part 2: storage)

Branch: `feat/theme-editor-storage`. Migration `_212` (new table `made_themes`). Nothing changes on screen.

### Interface

- Groundwork for the theme editor: themes that users make are stored on the server, at most 40, so every browser of an install has them. Which theme is shown stays a shared setting with **This device only**, as for the built-in ones.
- A change to a made theme shows at once in every open browser, and in one that was asleep as soon as it is connected again. The page is served with the shared made theme in it, and the wardrive page and chat window follow it too.
- A damaged row in the table does not hide the other themes and can be deleted.
- The server checks every theme file again with the same rules as the browser, before it is stored and when it is read, and stops reading at 32 KB.
- Deleting the theme that everybody follows puts the built-in theme it builds on in its place.
- Alarm, error, dialog and message text that a made theme makes hard to read gets the best shade for its background instead of the first that will do. Text that can be read is left as it is. Status text, packet badges and chat markup, which are mixed from other colours, are looked at too, and so are the labels of buttons, also under the pointer, and the whole distress alert.
- Colourblind mode picks a shade of its status colours that can be read on the cards of a made theme.
- A theme file that builds on a theme this version does not know gets a dark or a light one under it, by its own page colour.
- Two browsers that save the same theme cannot overwrite each other unnoticed: the second save is refused.
- Deleting a shared theme with a light and a dark version leaves a theme that follows the system, so nobody goes from light to dark.
- API: `GET` and `POST /api/themes/made`, `PUT` and `DELETE /api/themes/made/{id}`; WebSocket event `made_themes`.
