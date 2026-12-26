## Update 2026-12-26 (theme editor, part 2: storage)

Branch: `feat/theme-editor-storage`. Migration `_212` (new table `made_themes`). Nothing changes on screen.

### Interface

- Groundwork for the theme editor: themes that users make are stored on the server, at most 40, so every browser of an install has them. Which theme is shown stays a shared setting with **This device only**, as for the built-in ones.
- A change to a made theme shows at once in every open browser. The page is served with the shared made theme in it, and the wardrive page and chat window follow it too.
- The server checks every theme file again with the same rules as the browser, before it is stored and when it is read, and stops reading at 32 KB.
- Deleting the theme that everybody follows puts the built-in theme it builds on in its place.
- API: `GET` and `POST /api/themes/made`, `PUT` and `DELETE /api/themes/made/{id}`; WebSocket event `made_themes`.
