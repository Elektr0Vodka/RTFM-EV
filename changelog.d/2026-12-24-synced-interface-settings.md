## Update 2026-12-24 (settings that follow you to every browser)

Branch: `feat/synced-interface-settings`. Migration `_202` (`app_settings.interface_settings`).

### Settings

- Theme, CRT effects, map tint, Winter, sounds and the buddy are now stored on the server and are the same in every browser. A change shows at once in every open browser (#573).
- **This device only**, beside each of them, lets a browser keep its own choice.
- New block **The same on all your devices** (Settings > Appearance and accessibility): what this browser keeps to itself, **Use these settings on all my devices** and **Follow the shared settings here**.
- Nothing changes on screen after the update. A browser that was in use keeps its own look and asks once, at the first change, whether to follow from now on. A browser that never opened the app follows.
- Font size, colourblind mode and reading font stay per browser, and say so.
- The page is served with the shared look in it and sets the theme before the first paint. Until now every page load first showed the default theme for a moment. The chat window and the wardrive page use the same choices.
- With reduced motion set on a device, Winter switched on elsewhere does not start to move there.
- API: `interface_settings` in `GET` and `PATCH /api/settings`; WebSocket event `shared_settings`.
