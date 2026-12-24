# Frontend AGENTS.md

This document is the frontend working guide for agents and developers.
Keep it aligned with `frontend/src` source code.

## Stack

- React 19 + TypeScript 6
- Vite
- Vitest + Testing Library
- shadcn/ui primitives
- Tailwind CSS 4 utility classes + local CSS (`index.css`, `styles.css`). There is no `tailwind.config.js`: the theme is the `@theme` block in `index.css`
- Sonner (toasts)
- Leaflet / react-leaflet (map)
- `@michaelhart/meshcore-decoder` installed via npm alias to `meshcore-decoder-multibyte-patch`
- `meshcore-hashtag-cracker` + `nosleep.js` (channel cracker)
- Multibyte-aware decoder build published as `meshcore-decoder-multibyte-patch`

## Code Ethos

- Prefer fewer, stronger modules over many thin wrappers.
- Split code only when the new hook/component owns a real invariant or workflow.
- Keep one reasoning unit readable in one place, even if that file is moderately large.
- Avoid dedicated files whose main job is pass-through, prop bundling, or renaming.
- For this repo, "locally dense but semantically obvious" is better than indirection-heavy "clean architecture".
- When refactoring, preserve behavior first and add tests around the seam being moved.
- Values used as hook dependencies keep the same reference while unchanged: a module-level empty array instead of `|| []`, `useMemo` for derived lists, and refs read inside a memoized handler object listed in its dependencies.

## Frontend Map

```text
frontend/src/
├── main.tsx                # React entry point (StrictMode, root render)
├── App.tsx                 # Composition root: calls the hooks (their order is the effect order) and hands the props to AppShell or a popup shell
├── app/                    # Pieces of App.tsx that are not hooks
│   ├── conversationPaneProps.ts # buildConversationPaneProps: everything the conversation pane and the contacts page get
│   ├── infoPaneProps.ts     # buildInfoPaneProps: contact sheet, contact page and channel pane (same actions)
│   ├── settingsModalProps.ts # buildSettingsModalProps: the settings view
│   ├── settingsProps.ts     # Props that only pass an app setting on, with shared fallbacks (NO_STRINGS etc.)
│   ├── AppProviders.tsx     # Browser-local display contexts (distance unit, payloads, hop width, location preview)
│   └── AppDialogs.tsx       # Channel import/export and delete-contact dialogs
├── api.ts                  # Typed REST client (api.*) and apiFetch, the only fetch() to /api (see "Calling the backend")
├── types.ts                # Shared TS contracts
├── useWebSocket.ts         # WS lifecycle + event dispatch
├── wsEvents.ts             # Typed WS event parsing / discriminated union
├── prefetch.ts             # Consumes prefetched API promises started in index.html
├── bundling/precompress.ts # Build plugin (both Vite configs): .gz + .br copies of js/css/json/svg/wasm/txt >= 1 KB, served by app/frontend_static.py
├── index.css               # Global styles/utilities
├── styles.css              # Additional global app styles
├── themes.css              # Color theme definitions (all but MCEU)
├── themes-mceu.css         # MCEU themes: tokens, controls, page heads, cards, chat
├── themes-mceu-shell.css   # MCEU themes: sidebar, top bar, phone bar, drawer
├── themes-mceu-map.css     # MCEU themes: map controls, cards, sheets, popups
├── accessibility.css       # Reading-font overrides (data-reading-font on <html>) + the global prefers-reduced-motion rule
├── contexts/
│   ├── DistanceUnitContext.tsx # Browser-local distance-unit context/provider
│   ├── PathHopWidthContext.tsx # Browser-local path hop-width display preference
│   ├── RichPayloadContext.tsx  # Browser-local rich MeshCore payload rendering preference
│   ├── MessageLayoutContext.tsx # MessageList row layout: 'bubbles' (default), 'lines' (chat popup) or 'cards' (Atlas layout)
│   └── PushSubscriptionContext.tsx # Push subscription state context/provider
├── lib/
│   └── utils.ts            # cn() - clsx + tailwind-merge helper
├── networkGraph/
│   └── packetNetworkGraph.ts # Packet→network graph construction shared by visualizer surfaces
├── winter/                 # Snow, the snowman and his game over the app, see "Winter layer"
├── soundscape/             # Generative music from heard packets, see "Soundscape"
│   ├── rules.ts            # Pure: voices per payload type, moods, notes, settings, placement, beat patterns
│   ├── engine.ts           # Web Audio graph + instruments (lazy-loaded; AudioContext factory injectable)
│   ├── feed.ts             # New rawPacketStore stats observations -> sound events (no backlog replay)
│   └── controller.ts       # The one soundscape of the app: state store, engine load, contact positions
├── popout/                 # Chat-only popup window (`?popout=chat|single`), see "Chat popup"
│   ├── popoutMode.ts       # Mode from the URL, popup/main URLs, window.open helpers, chat-vs-tool check
│   ├── ChatPopoutShell.tsx # Popup shell: toolbar, conversation list, ConversationPane, recent senders
│   ├── popoutLists.ts      # Pure: conversation list sections + recent senders (sorting, toggles, distance)
│   ├── popoutListPrefs.ts  # Sort order per section, folded sections, list toggles, sender sort (localStorage)
│   ├── popoutSkin.ts       # Skin (mirc / mirc-dark / theme) + layout persistence, applied without saving the theme
│   ├── mainPresence.ts     # BroadcastChannel "is a main tab open?" (popup stays silent if so)
│   ├── FinderPopoutShell.tsx # Channel Finder window (`?popout=finder`, not a chat PopoutMode): header + CrackerPanel `inPopout`; App renders it instead of the shells, no sound/notifications there, main.tsx skips main presence
│   ├── finderPresence.ts   # BroadcastChannel hand-over: the finder window announces itself (and whether it searches); the main tab's finder then shows a notice and will not start; while one is believed open the main tab re-probes every 10 s (a closed tab does not always say goodbye)
│   └── popout.css          # mirc / mirc-dark tokens and bevels (imported in main.tsx)
├── stores/
│   └── rawPacketStore.ts   # Overheard packet stream + session stats, outside React
├── hooks/
│   ├── index.ts            # Central re-export of all hooks
│   ├── useConversationActions.ts   # Send/resend/trace/block conversation actions
│   ├── useConversationNavigation.ts # Search target, selection reset, and info-pane navigation state
│   ├── useConversationMessages.ts  # Conversation timeline loading, cache restore, jump-target loading, pagination, dedup, pending ACK buffering
│   ├── useUnreadCounts.ts          # Unread counters, mentions, recent-sort timestamps
│   ├── useRealtimeAppState.ts      # WebSocket event application and reconnect recovery
│   ├── useAppShell.ts              # App-shell view state (settings/sidebar/modals/cracker)
│   ├── useSoftResolutions.ts       # Applied prefix -> node soft links (plan 16), loaded per mount, keyed by lowercase prefix
│   ├── useRepeaterDashboard.ts      # Repeater dashboard state (login, panes, console, retries)
│   ├── useRadioControl.ts          # Radio health/config state, reconnection, mesh discovery sweeps
│   ├── useAppSettings.ts           # Settings, favorites, preferences migration
│   ├── useConversationRouter.ts    # URL hash → active conversation routing
│   ├── useContactsAndChannels.ts   # Contact/channel loading, creation, deletion
│   ├── useBrowserNotifications.ts  # Per-conversation browser notification preferences + dispatch
│   ├── useNewNodeNotifications.ts  # New-node browser notification preference (master + per-type) + WS event dispatch
│   ├── usePushSubscription.ts      # Web Push subscription lifecycle, per-conversation filters
│   ├── useFaviconBadge.ts          # Browser tab title + favicon (unread badge, brand name/icon); useAppBadge: the same count on the installed app's icon (Badging API)
│   ├── useReloadAfterUpdate.ts     # Toast with a Reload action when the server reports another build than the page was loaded from
│   ├── useEntranceSettled.ts       # Defers entrance animation work until layout settles
│   ├── useLiveMessageFilters.ts    # Chat filters and block lists as values and as refs for the WS handler; loads bot lists and radio settings state
│   ├── useChannelUnreadMarker.ts   # Unread divider of the open channel (resolveUnreadMarkerId) and its `summarizeAfter`
│   ├── useUnreadRefreshTriggers.ts # Re-fetch unread counts after a hop/malformed filter or bot list change
│   ├── useNewMessageDialog.ts      # New message dialog: prefill, bulk tab and result, add-contact link
│   ├── useConversationAlertToggles.ts # Notifications, sound mute and Web Push of the open chat
│   ├── useNotifyGate.ts            # May this window alert? (popup silent while a main tab is open); useGatedAlerts applies it
│   ├── useMentionTicker.ts         # Pending @mentions for the ticker
│   ├── useRegistryNames.ts         # Channel Registry names for #hashtag links, re-read when a mention is added
│   ├── useInitialAppData.ts        # First REST loads and the idle raw packet seed
│   ├── useFavoriteAndMuteToggles.ts # Optimistic favorite and mute toggles; useBlockToggles, useSpamFeedback, useCadToggle, useCreateCrackedChannel: one handler group each
│   ├── useRoomOrderedMessages.ts   # Room messages: live posts by arrival, replayed history by its (clock-corrected) send time; useAutoFocusMessageInput: focus on conversation change
│   └── useRememberedServerPassword.ts # Browser-local repeater/room password persistence
├── components/
│   ├── AppShell.tsx            # App-shell layout: status, sidebar, search/settings panes, cracker, modals, security warning
│   ├── PageErrorBoundary.tsx   # Around each lazy page (AppShell) and the app (main.tsx): message + Reload instead of a blank app
│   ├── ConversationPane.tsx    # Active conversation surface selection (map/raw/trace/repeater/room/chat/contact-info/empty)
│   ├── visualizer/
│   │   ├── useVisualizerData3D.ts   # Packet→graph data pipeline, repeat aggregation, simulation state
│   │   ├── useVisualizer3DScene.ts  # Three.js scene lifecycle, buffers, hover/pin interaction
│   │   ├── VisualizerControls.tsx   # Visualizer legends and control panel overlay
│   │   ├── VisualizerTooltip.tsx    # Hover/pin node detail overlay
│   │   └── shared.ts                # Graph node/link types and shared rendering helpers
│   └── ...
├── navigation/
│   └── pageRegistry.ts         # Page registry: every full-page view once (hash routes + aliases, title key, icon, group, gate, lazy view); see "Page registry"
├── utils/
│   ├── urlHash.ts              # Hash parsing and encoding (pages via the page registry)
│   ├── conversationState.ts    # State keys, in-memory + localStorage helpers
│   ├── messageParser.ts        # Sender/hashtag/mention parsing helpers used by the tokenizer
│   ├── chatEntities.ts         # tokenizeMessageText: text → ordered mention/url/hashtag/pubkey/coordinate tokens (pubkey/coord/url gated by app_settings.chat_*); coordinates include MGRS (mgrsText.ts)
│   ├── chatMarkup.ts           # Chat markup parser (MeshCore Open **bold** __italic__ _underline_ ~~strike~~ ```mono``` [r]colour[/r]) over the text with entity ranges kept whole; strip for plain-text places (search, bookmarks, notifications; backend twin app/chat_markup.py for web push); quote replies `@[Name] >fragment` (and the older `@[Name]\n>fragment..`) + findQuotedMessage; resolveReplyQuote prefers the exact anchor `reply_to_id`/`reply_to_text` from the server; gated by chatMarkupPreference.ts (localStorage, on by default; it also holds the reply-quote preference that replyText.ts uses to build `@[Name] >first 10 chars...` for the Reply button)
│   ├── mgrsText.ts             # findMgrsReferences: upper-case MGRS in text → lat/lon (mgrs npm); mirrors app/location_payloads.py
│   ├── coordinateFormat.ts     # Coordinate display format (decimal/dms/mgrs, localStorage + useCoordinateFormat) + formatCoordinates
│   ├── deviceConfigHistory.ts  # Plan 14 repeater pane snapshots: group by kind + diff vs previous (buildConfigHistory)
│   ├── pathUtils.ts            # Distance/validation helpers for paths + map
│   ├── traceMapUtils.ts        # Pure helpers: trace-result node locations + solid/dashed map segments (TraceRouteMap)
│   ├── pubkey.ts               # getContactDisplayName (12-char prefix fallback)
│   ├── contactAvatar.ts        # Avatar color derivation from public key
│   ├── rawPacketIdentity.ts    # observation_id vs id dedup helpers
│   ├── rawPacketStats.ts       # Session packet stats windows, rankings, and coverage helpers
│   ├── regionScope.ts          # Regional flood-scope label/normalization helpers
│   ├── meshcoreOpenPayloads.ts # Rich MeshCore Open payload detection/rendering helpers
│   ├── teamPayloads.ts         # MeshCore TEAM / signalk-meshcore payload parsing (#TEL:, #T:, #WAY:, #WRC:, #CAP:) + #WAY:/#TEL: builders for the composer
│   ├── sarPayloads.ts          # MeshCore SAR `S:` marker parsing (mirror of app/location_payloads.py), rendered as a MarkerMessage card
│   ├── trackerEvents.ts        # Window fan-out of the WS `tracker` event (ATAK / SAR positions and ATAK map objects)
│   ├── textReplace.ts          # Shared message text substitution helpers
│   ├── pathHopWidthPreference.ts # LocalStorage persistence for hop-width display toggle
│   ├── messageHopFilterPreference.ts # Chat "Hide unscoped" filter (localStorage) + read/clear of the legacy local "Hide by hop size" key (the hop filter now lives in app_settings.hidden_hop_widths; useAppSettings migrates the old key once)
│   ├── richPayloadPreference.ts  # LocalStorage persistence for rich payload rendering toggle
│   ├── visualizerUtils.ts      # 3D visualizer node types, colors, particles
│   ├── visualizerSettings.ts   # LocalStorage persistence for visualizer options
│   ├── a11y.ts                 # Keyboard activation for clickable elements and table rows; prefersReducedMotion()
│   ├── distanceUnits.ts        # Browser-local distance unit persistence/helpers
│   ├── lastViewedConversation.ts   # localStorage for last-viewed conversation
│   ├── contactMerge.ts            # Merge WS contact updates into list
│   ├── localLabel.ts              # Local label (text + color) in localStorage
│   ├── authRedirect.ts            # Lost reverse-proxy session (401/403): go to the saved sign-in address or reload; index.html repeats it for the prefetch
│   ├── pageNotification.ts        # Show a page notification; through the service worker where the page may not (mobile)
│   ├── appReload.ts               # window.location.reload behind an object (Settings > About button, update toast); an installed app has no reload button
│   ├── sidebarLayout.ts           # Sidebar order reconcilers (section/tool/favorites-group orders + per-favorite-group sort orders + hidden-entry overlay persist server-side in app_settings, reversing migration _051; rail-collapse and per-group collapse stay localStorage) + one-time legacy-order migration helpers + contact-group pure helpers (create/rename/delete/toggle membership, `group:<id>` section keys). Default order puts the chat sections (and contact groups) before Tools, and Tools starts collapsed (except in the tools-only phone view); stored order and collapse state win
│   ├── quickConversations.ts     # Favourites + recent lists for the rail and the phone switcher (follows hidden/order/sort settings)
│   ├── sidebarShortcut.ts        # `[` toggles the sidebar rail; ignored in text fields, dialogs and with Ctrl/Alt/Cmd (AltGr allowed)
│   ├── shortcutHelp.ts           # `?` opens the keyboard shortcut list (components/ShortcutHelpDialog.tsx)
│   ├── radioPresets.ts            # LoRa radio preset configurations
│   ├── publicChannel.ts           # Public-channel resolution helpers for routing/hash defaults
│   ├── fontScale.ts               # Browser-local relative font scale persistence/application
│   ├── accessibility.ts           # Colourblind mode + reading font (localStorage), data-cvd/data-reading-font/data-tone on <html>, status tokens as inline custom properties
│   ├── cvd/colorMath.ts           # CVD simulation (Machado 2009), CIEDE2000, WCAG contrast, HSL triplets
│   ├── cvd/palettes.ts            # Colourblind palettes per mode x tone (status + map/chart data colours); Off = today's colours
│   ├── theme.ts                   # Theme switching helpers
│   ├── autoFocusInput.ts          # Auto-focus input helper
│   ├── batteryDisplay.ts          # Battery level display helpers
│   ├── messageIdentity.ts         # Message identity/dedup helpers
│   ├── rawPacketInspector.ts      # Raw packet inspection helpers
│   ├── serverLoginState.ts        # Server login state helpers
│   ├── repeaterLoginMemory.ts     # sessionStorage: which repeaters this tab is logged in to, per radio identity
│   └── statusDotPulse.ts          # Status dot pulse animation helpers
├── components/
│   ├── StatusBar.tsx
│   ├── Sidebar.tsx             # Conversation list; Customize panel (section/tool/favorites-group reorder+hide) + Contact Groups (create/rename/delete); each contact_group renders as its own reorderable/hideable/collapsible section with a per-group A-Z/recent sort toggle (`sort_order`, persisted in the group) (see sidebarLayout.ts); `owned` section (plan 17 phase 3): contacts whose `owner_key` equals the radio's public key (`ownPublicKey` prop, from App `config`), bucketed by type, rendered only when non-empty. Thin composition root: memo boundary, search, rail or list, section switch; the rest is in `sidebar/`
│   ├── sidebar/                # Pieces of Sidebar.tsx (hooks keep the state, components only draw; RailToolGroups is the only memo boundary below the sidebar)
│   │   ├── sidebarTypes.ts            # SidebarProps, ConversationRow, FavoriteItem, ContactPillBucket
│   │   ├── sidebarStorage.ts          # Browser-local choices: section folds, "Heard on" SF filter, first section sort orders
│   │   ├── sidebarSort.ts             # Sort cycle, sort labels, shared name collator, favoriteGroupOf
│   │   ├── useSidebarLayout.ts        # Section/tool/group/favorites order, hidden entries, tool group folds; re-sync from the server and saving
│   │   ├── useSidebarContactGroups.ts # Contact group create/rename/delete/sort/fold and the edit drafts (kept while Customize is closed)
│   │   ├── useSidebarRail.ts          # Collapsed rail: explicit choice or width, `[` shortcut
│   │   ├── useSidebarCollapse.ts      # Section folds; search opens all and restores them afterwards
│   │   ├── useSidebarLists.ts         # Channels and contacts: dedupe, sort, block and search filter, split off favorites
│   │   ├── useSidebarRows.ts          # Rows with unread/mention state, contact type pills, SF filter, Owned, group members
│   │   ├── ChatSections.tsx           # Favorites, Channels, Contacts, Owned and contact group sections
│   │   ├── SidebarSectionHeader.tsx   # Section heading: fold, sort, counts, mark read
│   │   ├── SidebarConversationRow.tsx # One channel or contact row
│   │   ├── SidebarActionRow.tsx       # Row (or rail icon) that opens a page or panel; ChatsEntry.tsx is the "Chats" entry built on it
│   │   ├── ToolRows.tsx               # Tool rows under their group headings (ToolGroupRows) and the rail's icon list (ToolIcons)
│   │   ├── CustomizeSidebarPanel.tsx  # "Customize sidebar": DragList, GroupDragList, OffToolsHint, contact groups, reset
│   │   └── SidebarRail.tsx            # The collapsed sidebar: RailToolGroups or ToolIcons, then RailConversations
│   ├── QuickSwitcher.tsx       # Phone "Switch chat" header button + bottom sheet (favourites, recent, "All chats" opens the drawer)
│   ├── sidebar/RailToolGroups.tsx # Rail tools, one icon and flyout menu per group
│   ├── sidebar/RailConversations.tsx # Rail chats (favourites, recent) with unread badges and hover/focus name label
│   ├── ChatHeader.tsx          # Conversation header (trace, favorite, delete)
│   ├── MessageList.tsx        # Message rows; #hashtag refs styled by state (followed/known/unknown) with an inline "+" to capture unknowns into the registry (auto-capture via app_settings.auto_add_mentioned_channels); hover React/Reply/Mark-unread/Delete (MessageRowActions) and reaction-target links (ReactionTargetLink); inline `<pubkey:type:Name>` contact shares (utils/chatEntities `findContactShares`, always tokenized, priority over the bare-pubkey scanner) render as ContactShareToken: known contact opens info, unknown shows name/type/short key + "Add contact" via `onAddSharedContact` (App: `handleCreateContact(name, key, false, type)`); rows with txt_type === TXT_TYPE_GROUP_DATA (GRP_DATA channel datagrams, marker text `[image] id=.. chunks=..` / `[data] type=.. len=..`) render an "Image (not supported)" / "Data (not supported)" placeholder instead of the text (a known data type names its project, "MCO Advanced data (not supported)", from `utils/groupDataTypes.ts`); a message with `mcoimg` (MCOimg picture rendered by the backend, from a GRP_DATA `0x0120` datagram or `im3:`/`im4:` text) shows that picture instead (`renderMcoImg` + `utils/messageImage.messageImageSrc`: PNG for v3, pixelated; SVG for v4, only ever through an `<img>`; whole-number upscale to about 160 px, size and byte count in the tooltip); a channel row without a sender shows "Unknown", never `conversation_key` (the channel secret), or "Image (could not decode)" when `mcoimg.ok` is false; view filters "Hide by hop size" (controlled by `hiddenHopWidths` from app_settings, saved via `onHiddenHopWidthsChange`) and "Hide unscoped" (localStorage) hide incoming rows except the jump target, and the unread divider moves to the first visible unread message (none when all unread rows are hidden)
│   ├── messageList/           # MessageList's module-level renderers, moved out unchanged: messageContent (payloads, tokens, hashtags, markup), messageReply (ReplyQuote), messageBadges (hop, direct, scope), MessageCardBody (re-exported from MessageList). The memo component and row cache stay in MessageList.tsx
│   ├── MessageInput.tsx       # Composer; with `onSendPicture` (set by ConversationPane for channels and client DMs) a Picture button opens PictureSendDialog. With `smaz` the byte counter and limit use the compressed form (`utils/smaz.ts`, the mirror of the backend rules) and a note says what goes out
│   ├── PictureSendDialog.tsx  # Pick an image, encode MCOimg v3 within the byte budget (utils/mcoimgEncode: lazy-loads the vendored upstream encoder from src/vendor/mcoimg via `?url&no-inline` into a classic Web Worker; own RGBA->palette mapping; binary search on size with Normal, High once at the end), preview, POST /messages/picture
│   ├── DeleteContactDialog.tsx # Asks "contact only" vs "everything about this node" (+ "also its messages"); App renders it while `pendingDeleteContactKey` is set, then calls handleDeleteContact(key, opts). DeleteScopeOptions is shared with BulkDeleteContactsModal's confirm step
│   ├── NewMessageModal.tsx     # Contact (with analyzer-link / key paste) / Contact link (meshcore:// import) / channel tabs
│   ├── ContactLinkShare.tsx    # On-demand meshcore:// link with copy (contact info + Settings > Radio)
│   ├── ChannelImportExportModal.tsx # Channel text-file export/import + Communities tab
│   ├── CommunitiesPanel.tsx    # meshcore-open communities: join (paste JSON / camera / QR image), add hashtag, export JSON/QR
│   ├── SearchView.tsx          # Full-text message search pane
│   ├── MentionsView.tsx        # Tools > Mentions: every message that mentions you (#mentions)
│   ├── BookmarksView.tsx       # Tools > Bookmarks (#bookmarks) and a chat's "Bookmarked only" list
│   ├── meshdeck/               # Tools > MeshDeck (#meshdeck): MeshDeckView (page), MeshDeckColumnView, MeshDeckCard, MeshDeckAddColumnDialog
│   ├── dashboards/             # Tools > Dashboards (#dashboards, #dashboard/<id>): DashboardsListView, DashboardView, CardFrame, dialogs, cardRegistry + cards/{core,mynode,app,entity}
│   ├── SettingsModal.tsx       # Settings page: search bar + save indicator, task sections (desktop: one section from the nav; phone: accordion), mounts each section's hosts under a SettingsBlockFilter
│   ├── RawPacketList.tsx
│   ├── PacketsPage.tsx         # Packets page (#packets, #packets/history, #packets/analyze): tab = conversation id; feed eager, History/Analyze lazy; old #raw/#packet-history/#analyze are registry aliases
│   ├── RawPacketFeedView.tsx   # Packets > Live feed: list + filters + inspector (stats are on Mesh Health > Trends > Live)
│   ├── RawPacketDetailModal.tsx # On-demand packet inspector dialog + RawPacketPasteInspector (shared paste-hex body)
│   ├── PacketWhoHeard.tsx       # Inspector section: packet hash + analyzer packet links (local), and the analyzer's observers of the packet on request (`POST /packets/who-heard`)
│   ├── MeshTrendsView.tsx      # MeshTrendsPanel: Mesh Health > Trends (lazy), inner Live / Historical tabs (#mesh-trends opens it)
│   ├── WatchesView.tsx         # Monitor > Watches (#watches): NodeWatchSettings in full + a button to Mesh Health > Route watch
│   ├── PerformanceView.tsx     # Tools view "Performance" (#performance): backend self-monitoring, panels in performance/
│   ├── SoundscapeView.tsx      # Tools view "Soundscape" (#soundscape): light field canvas + controls, see "Soundscape"
│   ├── SoundscapeMenu.tsx      # Header sound button + menu; also exports the mood picker, volume and bed toggle the page reuses
│   ├── KnowledgeBaseView.tsx   # Tools view "Knowledge base" (#knowledge-base): Handy Info links with `kb` set, grouped by category; add = flagged custom link, remove = unflag (handy_info overlay)
│   ├── ManualView.tsx          # Tools view "User Guide" (#manual): renders content/manual/{en,nl,de}.md for the active locale (EN fallback) with a section TOC; TOC scrolls in-pane and never changes the hash
│   ├── PacketFeedStatsPanel.tsx # Live tab: session packet-stat breakdowns (reads rawPacketStore)
│   ├── MeshTrendsHistoricalPanel.tsx # Historical tab: server-backed stats (GET /api/statistics)
│   ├── MeshRelayReceptionPanel.tsx # Mesh Health "Relay reception" tab: paged packets x relays pivot (rows per page in localStorage) + uncapped relay summary with expandable rows, live refresh (plan 21 S1)
│   ├── MeshLoopsPanel.tsx      # Mesh Health "Loops" tab (Loop finder, plan 37): GET /analysis/loops, kind filter, path with repeated ids marked, per-node counts; min hash + longest hop in localStorage `rtfm-loop-finder-settings`; exports the shared chip/path bits
│   ├── MeshScopeAuditPanel.tsx # Mesh Health "Scope audit" tab (plan 37): GET /analysis/scope-audit, declared vs heard region chips per repeater, statuses, unknown-scope share; exports the shared chips
│   ├── MeshFilterStatsPanel.tsx # Mesh Health "Spam & bots" tab: one report from GET /filter-stats feeds tiles, trend chart, filters section and exports; Scramble rewrites the report once before render
│   ├── MeshPacketTypesPanel.tsx # Mesh Health "Packet types" tab: GET /packets/type-traffic cells (bucket x payload type x route x hash size) shaped by utils/packetTypeTraffic.ts; split by one dimension, the other two filter; lines or stacked; no refetch on view changes
│   ├── MeshFilterStatsTables.tsx # Offender tables of that tab (senders, channels, source repeaters): sort, paging with the shared Mesh Health page size, CSV
│   ├── MeshRelayDetail.tsx     # Expanded relay row: totals, activity + signal charts, packet types, hop counts, recent copies
│   ├── AnalyzePacketView.tsx   # Packets > Analyze: paste-a-hex packet inspector
│   ├── MeshDiscoveryView.tsx   # Tools view: mesh discovery sweep (repeaters/sensors) + last-sweep results + repeater region discovery
│   ├── SnmpView.tsx            # Tools view "SNMP" (#snmp): every node with SNMP set up; sortable overview table, a row opens the node page, Poll now / Poll all now
│   ├── SnmpNodeView.tsx        # Tools view "SNMP" for one node (#snmp/<public key>): tiles, time range, graphs of stored polls (rates/totals), latest values, Poll now
│   ├── LanScanView.tsx         # Tools view "Network scan" (#lan-scan): LAN discovery form (SNMP on, app port opt-in with warning), progress polling, found devices, Set up SNMP on the matched contact
│   ├── mynode/LiveSignalCard.tsx # My Node "Live signal": RSSI per live packet by type vs the stored noise floor; last/floor/peak/margin meters (summarizeSignal)
│   ├── mynode/packetTypeColors.ts # typeColor(): packet type colours shared by the My Node charts and LiveSignalCard
│   ├── FleetView.tsx           # Tools view "Fleet" (#fleet): the asset register; search, status filter, sortable table, add owned nodes, CSV/JSON export
│   ├── FleetAssetView.tsx      # Tools view "Fleet" for one asset (#fleet/<id>, #fleet/new): the edit form, the read-only "On the mesh" box, delete
│   ├── FleetTemplatesView.tsx  # Tools view "Fleet" > Config templates (#fleet/templates): list, JSON document editor, variables
│   ├── FleetOnboardView.tsx    # Tools view "Fleet" > Onboard a device (#fleet/onboard): the USB onboarding wizard (plan 32 phase 6)
│   ├── MapView.tsx             # The map page: layers, popups, packet playback. Stored choices in map/mapViewSettings.ts, its layer rows, filters and settings sections in map/controls/mapPanelContent.tsx (buildMapPanelContent, called from one useMemo; see "Map controls"), resolvePacketContacts in map/resolvePacketContacts.ts (re-exported)
│   ├── TracePane.tsx           # Trace page: Path trace tab (multi-hop route trace builder/results) + Antenna test tab + Records tab
│   ├── antennaTest/            # Antenna test tab: AntennaTestPanel (setup, run, saved runs), AntennaTestReport (report + compare), antennaTestRunner (direct traces round by round; 422 = missed reply, other errors stop), antennaTestCandidates (repeaters/rooms, direct-heard pre-selected via latestAdvertHops)
│   ├── traceRecords/           # Records tab: TraceRecordsPanel (six record cards from GET /trace-records, map dialog, delete). Passive: no control on it may send a trace
│   ├── VisualizerView.tsx
│   ├── PacketVisualizer3D.tsx
│   ├── PathModal.tsx
│   ├── PathRouteMap.tsx
│   ├── TraceRouteMap.tsx        # Draws a TracePane result on a map (hops at known/manual locations, dashed gap over skipped hops, SNR tooltip); shares marker/colour helpers with PathRouteMap via map/routeMapVisuals.ts
│   ├── ChannelRegistryView.tsx # Channel registry page (#channel-registry, localStorage via lib/channelManager): filters, sortable table, import/export, add/edit; pieces in channelRegistry/ (registryViewUtils, RegistryRows, EditChannelModal, AddChannelDialog)
│   ├── CrackerPanel.tsx       # Browser channel finder; wordlist = the selected lists (bundled ENGLISH_WORDLIST, `public/wordlists/nl.txt`, `public/wordlists/known-channels.txt` from MCCL, custom uploads; any combination, `lib/wordlistSelection.ts`) + remote sync + registry names ("Sync from channels" button, meshcore-wordlist-registry-cache) + "Mentioned #channels" (`GET /api/chat-words/mentions/words`, selection flag `mentionedChannels`, default on)
│   ├── finder/                # Channel Finder parts: FinderPerformancePanel (GPU Auto/Off, GPU intensity Light/Normal/Turbo = `gpuDispatchMs` 250/library default/10000, CPU worker count; `lib/finderPerformance.ts`, localStorage `meshcore-finder-performance`; defaults = the old path: library GroupTextCracker on the GPU with unchanged options, pinned in `crackerPanelPerformance.test.tsx`; without WebGPU or with GPU Off the search runs on `lib/finderCpuEngine.ts`, a Web Worker pool (`workers/finderCpu.worker.ts`, slices in `lib/finderCpuScan.ts` using the library's exported `deriveKeyFromRoomName`/`getChannelHash`/`verifyMac`; each hit and the public key are checked by a second GroupTextCracker with `forceCpu`, so the filters are the library's), FinderMethodsPanel (wordlist / word pairs / name guess + length per live and stored packets, age window; `lib/finderMethods.ts`), FinderListsPanel (per-list on/off, counts, order, view, download, upload; order and the synced/registry switches in `lib/wordlistLayout.ts`), WordlistWordsDialog (search, download, add/remove words of a stored list via `POST /api/wordlists/{id}/words[/remove]`). CrackerPanel also has the historical scan (rounds of stored undecrypted group packets from `POST /api/packets/undecrypted/group-samples` with the ids tried so far; the next round starts when no stored item is pending while the finder runs; stored items are checked with `POST /api/packets/undecrypted/check` before cracking, live packets go first) and a stale-rebuild guard (generation counter)
│   ├── ChatWordsDialog.tsx    # Learn from chat (opened from CrackerPanel): live learner settings, review of held words, one-off scan of stored chat, #channel mentions; "hide known" filters against the words CrackerPanel loaded
│   ├── ContactAvatar.tsx
│   ├── ContactInfoPane.tsx     # Contact detail sheet (mobile; wraps ContactInfoBody)
│   ├── ContactInfoBody.tsx     # Shared contact-info section stack (region-aware: Sheet + full page); the larger sections live in contactInfo/ and are re-exported from here
│   ├── contactInfo/            # ContactInfoBody sections: ContactTelemetrySection (+ GPS mini-map), ContactAnnotations, ContactActivitySections (message stats, most active channels, activity charts), ContactLocationSections (positions, beacon history, tracker fixes), ContactGroupsSection, NearbyRepeatersSection, ContactInfoParts (SectionLabel, InfoItem)
│   ├── ContactInfoView.tsx     # Desktop full-page contact info (3 columns + minimizable repeater/room login)
│   ├── ContactStatusInfo.tsx   # Contact status info component
│   ├── ContactPathDiscoveryModal.tsx # Forward/return path discovery dialog
│   ├── ContactRouteSuggestions.tsx   # Suggested DM routes for companions + on-request analyzer check
│   ├── ContactLoopsSection.tsx # Contact info "Loops (48 h)": GET /analysis/loops/node/{key}; always for repeaters, else only when a loop points at the node
│   ├── ContactScopeAuditSection.tsx # Contact info "Scope audit (48 h)" on repeaters: GET /analysis/scope-audit/node/{key}; "No list" when nothing is stored
│   ├── ContactRoutingOverrideModal.tsx # Manual direct-route override editor
│   ├── RepeaterDashboard.tsx   # Layout shell - delegates to repeater/ panes
│   ├── RepeaterLogin.tsx       # Repeater login form (password + guest)
│   ├── RoomServerPanel.tsx     # Room-server auth gate + status banner ahead of room chat
│   ├── ServerLoginStatusBanner.tsx # Shared repeater/room login state banner
│   ├── ChannelInfoPane.tsx     # Channel detail sheet (stats, top senders)
│   ├── ChannelFloodScopeOverrideModal.tsx # Per-channel flood-scope override editor
│   ├── ChannelPathHashModeOverrideModal.tsx # Per-channel path hash mode override editor
│   ├── BulkAddChannelResultModal.tsx # Results dialog for bulk channel creation
│   ├── CommandPalette.tsx      # Command palette overlay, navigation only (nothing that transmits). Lists every sidebar tool from the page registry (`NAV_ENTRIES`, filtered by isToolAvailable, under the sidebar's group headings) and every settings section; only the chat/node groups are capped
│   ├── TapTooltipLayer.tsx     # Shows a native `title` in a bubble on a touch/pen tap (one document listener, mounted in main.tsx); skips interactive elements; `data-no-tap-tooltip` opts a subtree out
│   ├── shell/                  # Pieces of the app shell shared by the classic and the Atlas layout (AppBrand, ThemeSettingsDialog, AtlasSidebar head/foot)
│   ├── DirectTraceIcon.tsx     # Shared direct-trace glyph used in header/dashboard
│   ├── NeighborsMiniMap.tsx    # Leaflet mini-map for repeater neighbor locations
│   ├── settings/
│   │   ├── settingsConstants.ts          # Settings section type (task sections), order, labels, icons, LEGACY_SETTINGS_SECTION_ALIASES + resolveSettingsSection
│   │   ├── settingsRegistry.ts           # SETTINGS_BLOCKS: every block's section, host component, title key, scopes and search keys; searchSettings()
│   │   ├── SettingsBlock.tsx             # SettingsBlock (divider, scope badges, optional title; hidden when the section filter leaves it out) + SettingsBlockFilter
│   │   ├── SettingsScopeBadge.tsx        # The one scope chip: This browser / Server / Radio
│   │   ├── settingsSaveStatus.tsx        # useSettingsSaveTracker + SettingsSaveIndicator (saving / saved / failed)
│   │   ├── settingsUnsavedGuard.tsx      # SettingsUnsavedProvider, useSettingsUnsaved(id, dirty), useSettingsLeaveGuard() (useConfirm)
│   │   ├── SettingsRadioSection.tsx      # Host of the radio blocks: connection, identity, radios, parameters/location/telemetry (one Save), messaging + regions, advertising, firmware features
│   │   ├── radio/                        # Pieces of SettingsRadioSection: RadioDetailsCollapsible (radio stats), RadioAdvertisingSettings (advert interval + send buttons, own unsaved guard)
│   │   ├── SettingsLocalSection.tsx      # Host of the former Local Configuration blocks (appearance, chat display/parsing, notifications, spam guard switch, units, sign-in redirect); browser and server settings mixed, see the scope badges
│   │   ├── local/                        # Pieces of SettingsLocalSection: ThemePreview (sample chat, sidebar and banners under the theme picker), PushDeviceManagement (Web Push devices and conversations)
│   │   ├── SettingsFanoutSection.tsx     # Fanout integrations: list, edit screen, config CRUD; the per-type editors live in fanout/
│   │   ├── fanout/                       # One file per integration editor (MqttPrivate/MqttHa/MqttCommunity/ObserverPoll/MapUpload/Apprise/Webhook/Sqs ConfigEditor), CreateIntegrationDialog, ScopeSelector; pure helpers: fanoutConfig.ts (type definitions, defaults, normalize for save), fanoutSummary.ts (list summaries, status), fanoutScope.ts, appriseFormat.tsx
│   │   ├── SettingsRadioAppSection.tsx    # Host of the former Radio-App Management blocks: tracked telemetry, contact management, loadouts (Contacts and channels), TEAM beacon, TAK, companion bridge, SNMP agent (Integrations), unread summary (chat), name filter, malformed clock (Protection)
│   │   ├── ChannelSetsSettings.tsx        # Loadouts (channel sets, plan 08): save named groups of channels + contacts, "Load onto radio" with per-channel slot and per-contact results (/api/channel-sets)
│   │   ├── LoadoutDisconnectDialog.tsx    # Plan 08 slice 3: Disconnect (Settings > Connection) offers to load a loadout first; asks again when anything failed
│   │   ├── PartialNodeSyncModal.tsx       # Review + apply soft resolutions of partial nodes vs the external-map cache; lists applied soft links (collapsed) with a per-row remove (DELETE /partial-resolutions/{prefix})
│   │   ├── ExternalMapSyncSettings.tsx   # External node overlay block, hosted by SettingsMapSection so it works without a radio; loads its own cache status
│   │   ├── SettingsDatabaseSection.tsx   # Data and storage: DB size, storage cleanup, retention, DM decryption, backup, registry, wordlist, analyzers
│   │   ├── SettingsAboutSection.tsx     # Version, author, license, links
│   │   ├── DiagnosticsCard.tsx          # About: diagnostics block, report button switch, snapshot link; shares components/report/ with the "Report a bug" dialog (never sends anything; diagnostics stay out of the issue URL, utils/bugReport.ts)
│   │   ├── ThemeSelector.tsx           # Color theme picker
│   │   └── BulkDeleteContactsModal.tsx # Bulk contact deletion dialog; the confirm step has the same delete scope options as DeleteContactDialog
│   ├── repeater/
│   │   ├── repeaterPaneShared.tsx        # Shared: RepeaterPane, KvRow, format helpers
│   │   ├── RepeaterTelemetryPane.tsx    # Battery, airtime, packet counts
│   │   ├── RepeaterNeighborsPane.tsx    # Neighbor table + lazy mini-map
│   │   ├── RepeaterAclPane.tsx          # Permission table
│   │   ├── RepeaterNodeInfoPane.tsx      # Repeater name, coords, clock drift
│   │   ├── RepeaterRadioSettingsPane.tsx # Radio config + advert intervals
│   │   ├── RepeaterRegionsPane.tsx      # Region hierarchy / flood-allowed region names
│   │   ├── RepeaterLppTelemetryPane.tsx # CayenneLPP sensor data
│   │   ├── RepeaterOwnerInfoPane.tsx    # Owner info + guest password
│   │   ├── RepeaterTelemetryHistoryPane.tsx # Historical telemetry chart/table
│   │   ├── RepeaterClockSyncToggle.tsx  # Opt a tracked repeater into clock sync; reads/writes `clock_sync_repeaters` itself (shown in the telemetry history pane)
│   │   ├── RepeaterConfigHistoryPane.tsx # Stored pane snapshots with per-change diffs (plan 14)
│   │   ├── RepeaterActionsPane.tsx      # Send Advert, Sync Clock, Reboot
│   │   └── RepeaterConsolePane.tsx      # CLI console with history and type-ahead (static table in utils/cliCommands.ts; a suggestion only fills the input, it never sends; none for a line that starts with a space, which is sent as typed for `region load`)
│   └── ui/                     # shadcn/ui primitives (`confirm-dialog.tsx` and dialog sizes: see Dialogs and confirms)
├── types/
│   └── d3-force-3d.d.ts       # Type declarations for d3-force-3d
└── test/                      # Representative frontend test suites (not an exhaustive listing)
    ├── setup.ts
    ├── fixtures/websocket_events.json
    ├── api.test.ts
    ├── appFavorites.test.tsx
    ├── appStartupHash.test.tsx
    ├── conversationPane.test.tsx
    ├── contactAvatar.test.ts
    ├── contactInfoPane.test.tsx
    ├── integration.test.ts
    ├── mapView.test.tsx
    ├── messageCache.test.ts
    ├── messageList.test.tsx
    ├── messageParser.test.ts
    ├── rawPacketList.test.tsx
    ├── pathUtils.test.ts
    ├── prefetch.test.ts
    ├── rawPacketDetailModal.test.tsx
    ├── rawPacketFeedView.test.tsx
    ├── rawPacketIdentity.test.ts
    ├── repeaterDashboard.test.tsx
    ├── repeaterFormatters.test.ts
    ├── repeaterLogin.test.tsx
    ├── repeaterMessageParsing.test.ts
    ├── roomServerPanel.test.tsx
    ├── localLabel.test.ts
    ├── messageInput.test.tsx
    ├── newMessageModal.test.tsx
    ├── settingsModal.test.tsx
    ├── sidebar.test.tsx
    ├── statusBar.test.tsx
    ├── tracePane.test.tsx
    ├── traceMapUtils.test.ts
    ├── unreadCounts.test.ts
    ├── urlHash.test.ts
    ├── appSearchJump.test.tsx
    ├── channelInfoKeyVisibility.test.tsx
    ├── chatHeaderKeyVisibility.test.tsx
    ├── searchView.test.tsx
    ├── useConversationActions.test.ts
    ├── useConversationMessages.test.ts
    ├── useConversationMessages.race.test.ts
    ├── useConversationNavigation.test.ts
    ├── useAppShell.test.ts
    ├── useBrowserNotifications.test.ts
    ├── pageNotification.test.ts
    ├── useFaviconBadge.test.ts
    ├── useReloadAfterUpdate.test.ts
    ├── useRepeaterDashboard.test.ts
    ├── useRememberedServerPassword.test.ts
    ├── useContactsAndChannels.test.ts
    ├── useRealtimeAppState.test.ts
    ├── useUnreadCounts.test.ts
    ├── useWebSocket.dispatch.test.ts
    ├── useWebSocket.lifecycle.test.ts
    ├── rawPacketStats.test.ts
    ├── fontScale.test.ts
    └── wsEvents.test.ts

```

## Architecture Notes

### State ownership

`App.tsx` is now a thin composition entrypoint over the hook layer. `AppShell.tsx` owns shell layout/composition:
- local label banner
- status bar
- desktop/mobile sidebar container. The phone drawer starts with `shell/PhoneDrawerHead` (brand on the left, not a button; close X on the right), so nothing tappable sits where the menu button was and the sidebar's "Add Channel/Contact" row starts below it (upstream #366). It also ignores taps for `OPEN_TAP_GUARD_MS`, 500 ms, after it opens via `hooks/useOpenTapGuard.ts`, so a fast second tap on the menu button does not hit "Add Channel/Contact" under the finger, upstream #366; it stops pointer-down without preventing its default, because Radix skips its own inside-tap bookkeeping on a prevented pointer-down and would close the drawer)
- search/settings surface switching
- global cracker mount/focus behavior
- new-message modal and info panes

High-level state is delegated to hooks:
- `useAppShell`: app-shell view state (settings section, sidebar, cracker, new-message modal)
- `useRadioControl`: radio health/config state, reconnect/reboot polling
- `useAppSettings`: settings CRUD, favorites, preferences migration. A failed `handleSaveAppSettings` re-reads the settings, rejects, and toasts; a caller that reports the failure itself calls `markSettingsSaveErrorHandled(err)` (`utils/settingsSaveError.ts`) at the top of its catch so it is not reported twice
- `useContactsAndChannels`: contact/channel lists, creation, deletion
- `useConversationRouter`: URL hash → active conversation routing
- `useConversationNavigation`: search target, conversation selection reset, and info-pane state
- `useConversationActions`: send/resend/trace/path-discovery/block handlers and channel override updates
- `useConversationMessages`: conversation switch loading, embedded conversation-scoped cache, jump-target loading, pagination, dedup/update helpers, reconnect reconciliation, and pending ACK buffering
- `useUnreadCounts.loadUnreads` treats a `/unreads` answer as a snapshot: only the newest call may apply its result (`unreadRequestVersionRef`), and when local unread state changed during the request (`unreadMutationVersionRef`, bumped by a live message, a navigation, mark-read, rename or removal) it fetches again, at most `UNREAD_FETCH_MAX_ATTEMPTS` (3) in total, applying the last answer regardless.
- `useUnreadCounts` also persists reads for the open conversation: an incoming message there schedules `markChannelRead`/`markContactRead(id, messageId)` (250 ms debounce, newest boundary wins, flushed when the conversation changes). Not scheduled while `suppressAutoReadKeyRef` holds that conversation unread.
- `useUnreadCounts`: unread counters, mention tracking, recent-sort timestamps, server `last_read_ats`, `first_unread_ids` (the unread-divider anchor), and `markConversationUnreadFromMessage` ("mark unread from here")
- `useRealtimeAppState`: typed WS event application, reconnect recovery, cache/unread coordination; incoming messages hidden by the hop-size filter (`hiddenHopWidthsRef`) are stored but raise no unread count, recency bump, notification, sound or mention ticker, like a muted channel; the same applies to messages the server flagged `malformed` while the "Hide malformed" filter is on (`hideMalformedRef`, app setting `hide_malformed`) and to messages flagged `name_filtered` while "Hide by name pattern" is on (`hideNameFilteredRef`, app setting `hide_name_filtered`); the `name_filter_applied` event runs `reloadForNameFilter` (`handleVisibilityPolicyChanged` in `App.tsx`), because new patterns change flags on messages already loaded. The patterns are edited in `settings/NameFilterSettings.tsx`, under Contact Management; the server checks them, so a refused list stays in the box
- `useRepeaterDashboard`: repeater dashboard state (login, pane data/retries, console, actions)

`App.tsx` calls the hooks and hands their results to the shell. The large prop bundles are assembled by plain functions in `app/` (one per surface, no hooks in them), which take whole hook results (`radio`, `settings`, `conversation`, ...) and pick from them. A prop that only passes a setting on goes in `app/settingsProps.ts`. The order of the hook calls in `App` is the order their effects run in: the live filter refs and `channelsRef` are filled before `useWebSocket` opens the socket, and `useInitialAppData` comes after it. Small hooks that only `App` uses are imported from their own file, not through `hooks/index.ts`.

**The overheard packet stream is the one piece of app state that deliberately does not live in React.** It is held in `stores/rawPacketStore.ts` and read through `useSyncExternalStore`, because it updates several times a second with every packet the node hears - far more often than anything else - and only a few surfaces consume it (`MapView`, `VisualizerView`, `RawPacketFeedView`, `CrackerPanel`, and `PacketFeedStatsPanel` on the Mesh Trends Live tab). Held in `App` state it re-rendered the entire tree, including `MessageList`.

That gives the store a load-bearing invariant: **no ancestor of `MessageList` may call `useRawPackets()` / `useRawPacketStatsSession()`.** Nothing about the prop signatures enforces it - an innocuous-looking subscription added to `App`, `AppShell`, or `ConversationPane` silently restores the original slowdown. `src/test/appPacketIsolation.test.tsx` pins it by mounting the real ancestor chain and asserting `MessageList` does not re-render when packets arrive; it carries a negative control so the assertion cannot pass vacuously. Reach for packets in a new view by subscribing in that view, never by lifting them up.

### Memo boundaries and state in `App.tsx`

Every state change in `App` re-renders `App`, `AppShell` and `ConversationPane`. The heavy children below them are memo boundaries, so they redraw only when their own props change:

- `Sidebar`: unread counts, recency order, contacts, channels and settings. Not on health updates.
- `StatusBar`: health and config. Not on messages or contact updates.
- `ChatHeader`: the conversation, contacts, radio connected, the quick-switch button (one element per "other chats unread" value). Not on health or messages.
- `MessageList`: messages and contacts of the open chat. Not on health or messages in another chat. Inside it, each rendered row is kept with the inputs it was built from (`rowShared` for the list, `rowInputs` for the row) and reused while they are unchanged, so a new message renders one row. A contact change rebuilds the visible rows, which is what keeps names and nicknames current.

- `ChatListColumn` (`components/chatlist/`, the desktop chat list column): unread counts, recency, contacts and channels, like `Sidebar`. Each `ChatListRow` is memoised on its entry (`buildChatListEntries`, objects kept while unchanged) and reads its preview from `stores/conversationPreviewStore.ts` by key, so a new message redraws one row. Do not pass a row its list position.

`src/test/appRenderBoundaries.test.tsx` mounts the real `App` with a mocked API and replays live events (packets, adverts, messages, typing, health), counting renders of each boundary. `src/test/messageListRowCache.test.tsx` covers row reuse (new message, ack, nickname, unread divider). Set `WHY_RENDER=<file>` when running the first to list the props that broke a boundary, and `RENDER_COUNTS_OUT=<file>` to keep the counts.

Rules for adding state or props:
- A prop passed to a boundary keeps its reference while unchanged: `useCallback` for handlers, a module-level constant for an empty fallback (`appSettings?.x ?? NO_STRINGS`, never `?? []`), `useMemo` for derived arrays and objects, and a ref when a handler only needs the latest value at call time (`contactsRef`, `activeConversationRef`, the battery ref in `useConversationActions`). One inline arrow or fresh array silently redraws the whole subtree on every App render.
- A context provider value is memoised (`useMemo`), or every consumer redraws on each App render.
- State that changes several times a second does not go in `App`: keep it in a store with a subscribing leaf, as `stores/rawPacketStore.ts` does.
- DM outbox ("Send later"): `stores/dmOutboxStore.ts` holds the whole list (`api.getDmOutbox()`, replaced by every WS `dm_outbox` event). `components/DmOutbox.tsx` has `SendLaterControl` (the clock button next to Send, rendered by `MessageInput` only when `onSendLater` is passed), `DmOutboxStrip` (the contact's waiting messages above the composer, nothing when empty) and `DmOutboxDialog` (all contacts). `ConversationPane` passes `onSendLater` only for a full-key contact that is not a repeater, room server or the meshcomod command contact. State wording is `utils/dmOutboxText.ts` (`outboxStateText`). Tests: `test/dmOutbox.test.tsx`.
- A new value a row reads in `MessageList` goes in `rowShared` (list-wide) or `rowInputs` (per row); a value missing there leaves rows showing stale content.

`ConversationPane.tsx` owns the main active-conversation surface branching:
- empty state
- map view
- visualizer
- raw packet feed
- trace view
- repeater dashboard
- room-server auth/status gate before room chat
- normal chat chrome (`ChatHeader` + `MessageList` + `MessageInput`)

### Chat popup (`popout/`)

The **Chat window** button in `StatusBar` opens the same SPA with `?popout=chat` (multi-chat) or `?popout=single` (one detached conversation); the conversation stays in the hash, so `useConversationRouter` is unchanged. `App.tsx` reads the mode once (`getPopoutMode`) and then:

- renders `ChatPopoutShell` instead of `AppShell`, passing the same prop bundles. The shell reuses `ConversationPane` as it is, so chat behaviour cannot drift from the main app. It does not mount `Sidebar`, `StatusBar`, `BuddyHost`, `CommandPalette`, `CrackerPanel`, `MentionTicker`, `SettingsModal` or `RadioIdentityPrompt`.
- skips the raw packet seed and connects with `useWebSocket(handlers, 'chat')` (`/api/ws?events=chat`).
- passes `redirectConversation` to `useConversationRouter`: selecting anything that is not a channel, a non-repeater contact or search calls `openInMainApp` and is dropped. A popup opened on a non-chat hash shows a placeholder instead of the view.
- passes `forceInfoSheet` to `useConversationNavigation`, so contact info opens as the sheet (`ContactInfoPane`), never as the full-page `contact-info` view.
- gates `notifyIncomingMessage`, `notifyNewNode` and `notifyMentionSound` on `useNotifyGate` (through `useGatedAlerts`): silent while a main tab answers on the presence channel. The main tab announces itself from `main.tsx`.

`MessageList` reads `useMessageLayout()`. Each row's content (body, badges, delivery status, URL preview, row actions) is built once as local pieces and placed by one of two wrappers; a change to a piece applies to both layouts. In `lines` the row actions float over the line end on hover (they would otherwise take ~100px from every line), and the virtualizer uses `ESTIMATED_LINE_HEIGHT` and calls `measure()` when the layout switches. On a narrow touch screen (`useIsNarrowTouch`, `NARROW_TOUCH_QUERY` in `map/controls/breakpoints.ts`: no hover and under 640 px, a phone in portrait; #390) `bubbles` and `cards` split the actions: one `MessageRowActions` with only Reply beside the bubble or in the card header, and one `touch` strip with the rest (built from the same `rowActionProps`, so a new action lands there by itself) under the bubble or at the end of the chip row; time and badges are kept together as one wrapping unit (`META_UNIT_CLASS`). Without that media query the markup is unchanged.

Lists: `buildPopoutSections` and `recentSenders` (`popoutLists.ts`) take the sort order, the three toggles (favorites only, unread only, hide muted) and `origin`, the radio's own position, and stay pure; the shell only renders what they return. Each section has its own order (`POPOUT_SECTION_SORTS`; channels offer no distance orders). Public first and muted last hold in every channel order, and every order falls back to A-Z. Entries carry `distanceKm` (effective location via `getEffectiveLocation`, null when either end has no position), shown on the row while that list is sorted by distance. The open conversation is exempt from the toggles, not from the filter text. A filter query opens folded sections without changing the saved fold state. `popoutListPrefs.ts` stores all of it under `rtfm-popout-list-prefs`, validated per field on load, separate from the main sidebar's `remoteterm-sidebar-section-sort-orders`, and synced between popups through the `storage` event.

Skins: `applyPopoutSkin` sets `data-theme` (`mirc`, `mirc-dark`, or the saved theme) without calling `applyTheme`, so the saved theme is never changed; `mirc*` are not in `THEMES`. It also sets `data-popout-tone` (`light`/`dark`), which `popout.css` uses for the nick lightness, and forces the CRT effect attributes off under the mIRC skins. Not observable in jsdom: the real window layout, fonts and `window.open` behaviour; check those in a browser.

### Winter layer (`winter/`)

Snow, settled snow, frost, a snowman and a small game over the whole app. `WinterLayer` is mounted by `main.tsx` beside `App` (not in the chat popups, the Channel Finder window or on the radios page). Browser only: no API call, no radio.

- `engine.js` (types in `engine.d.ts`) draws everything on one fixed canvas with `pointer-events: none` and reads the pointer on `document`. It has no imports and holds no texts. It is plain JavaScript on purpose: dense drawing code whose public side is typed by hand; change both files together.
- **Presses.** A press on anything in `IGNORE` (buttons, links, form controls, roles, `.cursor-pointer`, `canvas`, maps, the buddy) is never the engine's. A press the engine uses (snowman, part, present, shovel) goes through `swallow()`, which keeps the `pointerdown` and the following `click` from the app. Keep both rules: the snowman can stand over a control that transmits. A new kind of clickable element that is none of the above needs a role or an entry in `IGNORE`.
- **Floor.** Elements marked `data-winter-floor` (the message box, the walkthrough offer, the Atlas tab bar) that are stacked at the bottom of the window and span its whole width raise the ground. A message box beside a sidebar does not: the snow lies on the window's bottom edge and stays under the text field (`pileRoom`). `measureWinterFloor` runs every 400 ms while the engine is loaded. Mark any other bar that sits at the bottom of the window.
- `controller.ts` is the module-level store (`useWinter`): choices, unlocks, scores, the entrance timers, and the lazy load of engine and lines. Off means nothing is loaded. `prefs.ts` holds the `rtfm-winter*` localStorage keys, the season (1 December to 6 January, the browser's own clock) and the daily challenge. Frost defaults to off.
- Reduced motion: Winter is off until the visitor switches it on; then it moves as for anyone.
- `lines/{en,nl,de}.ts` is what everybody says. The three packs hold the same lines in the same places (`winterPrefs.test.ts` checks it), because the album stores a line by its place. All made up: never quote a real channel message, never name or mock a person or a group. Labels and notes are ordinary `winter_*` i18n keys.
- Stacking: `WINTER_Z_INDEX` 35, under the Atlas status bar (40) and dialogs (50). Colours are `--snow-ink`, `--snow-deep` and `--snow-shade` in `themes.css`.
- Typing `letitsnow` in Message Search unlocks everything.
- Tests: `winterPrefs.test.ts`, `winterEngine.test.ts` (engine on a fake canvas context: floor, presses, hunt), `winterController.test.tsx`. How it looks, and the frame rate, cannot be seen in jsdom.

### Desktop buddy (`buddy/`)

`BuddyHost` (mounted once in `AppShell`) is a gate: it only tracks the preference and theme. Everything else (sprite download, polling, update checks) lives in the inner `ActiveBuddy` and runs only while a buddy is shown. App code never talks to the buddy directly: realtime handlers call `emitBuddyEvent` (`buddyEvents.ts`), which is a no-op without a listener.

- `buddyCatalog.ts` is the table of line kinds (`LINE_KINDS`: group and mood per kind) plus one builder per kind that returns a `BuddyLine` (`kind`, `group`, `mood`, `anchor`, `text`, `target`, `count`). Every line the buddy says goes through `say(line)` in `BuddyHost`. A new kind needs a row, a builder and a trigger; a new Tools page gets its tip key from its page registry entry (`tipKey`).
- `say()` order: group switched off = dropped; quiet (mute or quiet hours, `isBuddyQuiet`) = stored in `buddyHistory.ts` as not shown and counted in `HeldBack` by `line.count` (a page tip is dropped instead and not marked as said); otherwise queued, capped at 3 pending lines. When quiet ends (checked every 20 s and on every prefs change) one `quiet-summary` line is said.
- Player (`buddyPlayer.ts`, `loadBuddyAgent` returns one): decides what the buddy does and when. Every animation ends: by itself, or at its `maxMs` plus 1.5 s for the exit frames, then it is cut. Idle animations and tricks are soft: they get 1.2 s to make way for anything else. After something was done it idles, with pauses of 5 to 20 s and blinks in between (`prefers-reduced-motion`: one idle animation, then it stands still). At rest only the timer of the next pause runs; in a hidden tab nothing is played, what was on is cut and its `onEnd` is called. `hide()` always reaches its callback. `TRICKS` (`buddyActing.ts`) lists the animations that are fine out of nowhere: none that say something happened (`Alert`, `EmptyTrash`), leave the screen or are half of a movement (`...Return`).
- Figure (`buddyFigure.ts`): what the buddy looks like. The player knows only the `BuddyFigure` interface, so a character that is not a sprite sheet can be added: it plays named animations, gives its current `picture()`, and may travel in its own way with `goTo(trip, done)` (the trip has the spot, the time and the box it is going to). `SpriteFigure` steps clippyjs data. An empty 0 ms frame is a branching point or the end marker and is never drawn (drawing it made Merlin, Genie, Bonzi, Wabbit and Birdie vanish); an animation that wraps up only goes forward, so a loop without an exit ends too.
- Own buddies (`buddy/own/`, see its `README.md`): ElektroVodka, Sarkasper and Richard are 3D figures built from code with three.js, one shared system (rig, movements, screen face, options, character-cell output) with a preset per character in `evCharacters.ts`. Everything up to `evAnimator.ts` is pure and steps time by hand; `evModel.ts` / `evRenderer.ts` / `evBuddy.ts` need a canvas or WebGL. `evFigure.ts` is the adapter: `createOwnPlayer` gives a `BuddyPlayer` with its own element, balloon (four styles, theme tokens) and dragging, and maps the player's Microsoft Agent names to movements (`MOVES`). Nothing in the app imports it yet. It may only ever be reached through a dynamic import, so three.js is not fetched for anyone who uses another buddy.
- Seam additions for a figure that is not a sprite: optional `BuddyFigure.attend(notice, done)` (go to what a line is about; `BuddyPlayer.attend` wraps it with a 25 s limit), and on `BuddyBody` an optional `voice` and `onBack`. While an own buddy is on an errand its figure ignores `play` / `exit` / `stop` for other animations, or the player's idle animations would take the errand away.
- Voices (`buddyVoice.ts`): `voicedT(t, voice)` takes `buddy_<line>__<voice>` when the catalog has it, else the plain key, so line builders need no change.  A voiced line must take the same placeholders as the plain one. Excuses after wandering off are `buddy_excuse_<1..6>__<voice>`, said as a `tip` line.
- Making an own buddy (people's version: `docs/features/making-a-buddy.md`, keep the two in step). A character is a preset, `buddy/own/presets/<id>.json`: values only (`format`, `id`, `name`, `options`, `voice`, `habits`, optional `moves`), no code and nothing that is fetched. `parseEvPreset` (`evPreset.ts`) refuses unknown fields and values and lists every problem in words; `EV_CHARACTERS` is built with `loadEvPreset`, so a broken shipped preset fails at import. To add one: `npm run buddies:new -- <id> "<Name>"` (copies `_template.json`), edit it, add the id to `EV_CHARACTER_IDS` and `EV_CHARACTERS`, optional lines `buddy_<line>__<id>` in all three catalogs, then `npx vitest run src/test/evPresets.test.ts` (reads every preset file, plays every mapped animation, lays the face into cells) and `npm run buddies:check` (type-check, ESLint and Prettier of `harness/buddies/`, a CI step). Preview and screenshots: `npm run buddies` (port 5198, `evShots.all()` in the console). A new part is code in `evOptions.ts` + `evParts.ts` + `evModel.ts`, a new movement a clip in `evClips.ts` plus an entry in `evClearance.test.ts`; add either to the allowed values in the how-to. House rules for a character: original design, no logos or brand marks, no real person without consent, shared parts or new parts made in code, no outside models, textures, fonts or images.
- Not observable in jsdom: anything drawn (no WebGL, no 2D canvas). `evFigure.test.ts` checks the seam with fake timers; looks and motion are checked on the preview page (`frontend/harness/buddies/`).
- Acting (`buddyActing.ts`): `actingFor(id, figure)` gives a `BuddyScene` (animation, movement of the whole figure, mirror image) for every cue: five moods, pointing and travelling in four directions. General rules first: the first name in `CHAINS` that really moves (some characters have names that are one still picture), else a `BodyMotion` (hop, shake, bounce, nod, tilt, lean, travel; keyframes from `motionKeyframes`, played with `Element.animate`, never with reduced motion). `NOTES` holds what names do not tell, judged by eye from the frames: Milton and Charlie are drawn the other way round (`swapped`), a one-sided gesture that may be mirrored (`mirrors`), separate `...Return` animations (`returns`, only Merlin, Genie, Peedy and Bonzi: the converter joins them for the others) and extra idle animations. A new character works without a row; `buddyActing.test.ts` checks every cue of every character.
- A line (`BuddyHost`): the mood plays first (3 s cap); the text comes when it ends, or after 1.2 s; then the gesture toward `line.anchor`, held for up to 2 s. The queue step completes when both the acting and the text are done. `enqueue` is the player's own queue; a step must call `done`.
- Movements are transforms on the buddy element, so its drawn box is off while one runs. `BuddyPlayer.still()` cancels it on mousedown, before the library reads that box for dragging.
- Anchors (`buddyAnchors.ts`): components tag an element with `data-buddy-anchor` (`Sidebar` conversation rows via `conversationAnchor`, and `status-radio` / `status-battery` / `status-update` in `StatusBar`). `findAnchorPoint` runs when the line is said and returns null for an element that is absent, has no size or is off screen; then there is no gesture. clippyjs only knows four directions. The other ids in `BUDDY_ANCHORS`, `toolAnchor` (sidebar Tools rows) and `tabAnchor` (Atlas phone tabs) exist for the guided walkthrough below.
- Prefs (`buddyPrefs.ts`, localStorage): `rtfm-buddy-groups-off`, `rtfm-buddy-mute-until` (a mute "until reload" is kept in memory only), `rtfm-buddy-quiet-hours`, `rtfm-buddy-battery-warned` (seed for `BatteryWatch`, so a reload does not repeat a warning). `BuddySettings` renders everything in Settings > Appearance and accessibility and only the picker and threshold in the theme dialog (`compact`).
- Outages (`OutageWatch` in `buddyLogic.ts`, one instance in `ActiveBuddy`, warned keys persisted in `rtfm-buddy-services-warned`): a key warns once after it has been down for the grace period without a break and re-arms when it is seen up. `fanout:<config id>` comes from `health.fanout_statuses` (up = status `connected`, 60 s grace, checked on every health update and every 30 s); `snmp:<public key>` from `api.snmpNodes()` every 5 minutes (stored data only, nodes with `poll_enabled`, down = `last_error` set, no grace). Neither is tracked while the `services` group is switched off, so nothing is marked as warned that was never said. The buddy must never call `api.pollSnmp` or `api.discoverSnmpAddress`.
- Failed sends: `useRealtimeAppState.onMessageFailed` emits `send-failed` only for a `PRIV` message found in `conversationMessageCache` (`find`) whose chat is not the active conversation. A message this browser has not cached is not announced.
- Click menu (`BuddyMenu.tsx`, rendered by `ActiveBuddy` through a portal on `<body>`, same z-index as the balloon): a single click on the buddy opens it after the double-click window (250 ms), so the double-click trick is unchanged; a press that ended more than 5 px away was a drag. It closes on Escape, a press elsewhere, a press on the buddy, and when the buddy starts to speak (the balloon uses the same spot). Views: the menu and the recap (`getBuddyHistory()`, newest first). `BuddyTarget` has two kinds for it: `manual` (`requestManualSection` from `utils/manualNavigation.ts`, then the normal `manual` conversation; `ManualView` takes the section on mount or on the `rtfm-manual-section` event) and `recap` (the quiet summary's click target). `pageHelpSection` (`buddyLogic.ts`) maps a page to a User Guide section id; a full page gets it from `helpSection` in its page registry entry. Every item navigates or changes a browser-local setting; none may call an endpoint that transmits.
- clippyjs 0.1.0 supplies the elements, the balloon and dragging; its animator and queue are never started. `playerFor` in `agents.ts` is the only place that touches its private members; recheck them on any clippyjs upgrade: `_el`, `_animator._data`, `_animator._mapUrl`, `_animator._overlays`, `_balloon._balloon`, `_balloon.speak`, `_balloon.CLOSE_BALLOON_DELAY`, `_dblClickHandle` (removed: it plays a random animation through the library's queue), `_targetX` / `_targetY` (set on mousedown, or a click puts the buddy back where the last drag ended).
- Not observable in jsdom: which animation frames play and how long they take. Check those in a browser (frames show as `background-position` on the `[data-buddy]` element).

#### meshcomod command contact (`utils/meshcomodContact.ts`, `MeshcomodContactNotice.tsx`)

`isMeshcomodCommandContact` (prefix `4d455348434d`, mirrors `app/meshcomod_contact.py`) marks meshcomod's local command contact. `ConversationPane` shows `MeshcomodContactNotice` instead of the unknown-profile banner (its buttons call `MessageInputHandle.setText`, they never send), turns the DM header CLI toggle off and passes `confirmSend` to `MessageInput` for `isRiskyMeshcomodCommand` texts (declined = text stays, nothing sent). `ChatHeader` hides path discovery, trace, analyzer lookup, flood scope and the location menu; `ContactInfoBody` hides telemetry, residency, permission switches, link sharing, the remote console and route suggestions. `useRealtimeAppState` sends no notification, sound or buddy `dm` event for its replies but keeps the unread count.

#### Guided walkthrough (`buddy/buddyTour*.ts`, `BuddyTourRunner.tsx`, `BuddyTourOffer.tsx`)

A buddy-led tour of the app. It never blocks the page (no backdrop, no focus trap, the ring has `pointer-events: none`) and it only navigates: no stop types, opens a composer or sends.

- Offer (`BuddyTourOffer`): a bar in the `AppShell` flex column (above the Atlas tab bar), not a fixed overlay, so it covers no page control and dialogs open above it. Keep `BuddyHost` at that spot in the column.

- State (`buddyTour.ts`, `useBuddyTour`): `idle`, `offer`, `running`, `paused`. localStorage `rtfm-buddy-tour` holds `{ status: offer | paused | done | declined | existing, step }`. `running` lives in memory only, and every stop is stored as `paused`, so a reload during a tour comes back paused at that stop.
- Fresh install (`buddyTourBoot.ts`): the FIRST import of `main.tsx` (also before `gateway/bootstrap`, which writes a marker key on the first load in multi-radio mode), with no imports of its own. It writes `offer` when localStorage holds no app data and `existing` otherwise, once. Other modules write defaults while they load (the theme, the sidebar state), so anything imported before it would make every browser look like an existing user. Keys that can exist before the app ran go in `NOT_APP_DATA`.
- Stops (`buddyTourSteps.ts`): one row per stop with `page` (opened through the `BuddyHost` navigation props) and `anchors` in order of preference. The first anchor on screen wins, which is how one table serves the classic layout, Atlas, the sidebar rail and both phone layouts (there the sidebar stops fall back to the menu button or an Atlas tab; the drawer is a modal sheet and is not opened). A stop about a sidebar Tools row falls back to the Tools section (`sidebar-tools`), because the row is not rendered while Tools (folded by default) or its group is folded, or the tool is hidden. In the rail's Groups mode the `tools` stop points at the group icons (`rail-groups`) and the `my_node` and `guide` stops at the icon whose menu holds the tool (`railGroupAnchor(key)`; one element can carry several anchor ids, separated by spaces), each with its own text. While the sidebar is the collapsed rail, the `sidebar` and `conversations` stops point at its expand button (`sidebar-expand`, set by `Sidebar` only then); a stop's `textVariants` gives an anchor its own text, `buddy_tour_<id>_<variant>_text`. No anchor on screen: text only, the buddy stays home. `needsChannel` stops are left out when there is no channel. A new stop needs a row and `buddy_tour_<id>_title` / `_text` in every locale.
- Runner (`BuddyTourRunner.tsx`, rendered by `ActiveBuddy` while running): re-reads the target every 300 ms and on resize, scrolls a target that is rendered but out of view into view, and again during the first 10 s if the loading page pushes it away (any wheel, touch, pointer or key input ends that), and waits up to 2.5 s for the target of a page that is still loading. A block taller than half the screen counts as on screen when its top is, even if its middle is not. Placement is pure geometry in `buddyTourPlacement.ts`: the buddy stands beside the target and outside the `nav` / `header` / `aside` / `form` / dialog it is part of; the panel goes next to the buddy, clear of the target. Once the user drags the buddy it stays put for that stop.
- Movement (`BuddyPlayer.goTo`): the figure's own `goTo` when it has one, else a CSS transition on the buddy element plus its travel scene, not the library's `moveTo()`. `travelMs` gives 350 to 1100 ms by distance, and 0 (a jump) with `prefers-reduced-motion`. Clearing the inline transition does not stop a transition that is already running; a later glide retargets it.
- `BuddyHost` gate: `offer` renders only the card (no sprite is loaded). `running` without an active buddy mounts `ActiveBuddy` with the default buddy and `tourOnly`: `talker` is null, so nothing is said or polled, and the buddy is disposed when the tour stops. The preference and the discovered flag are not written.
- With an active buddy, a running tour counts as quiet: `say()` holds lines back and the summary follows when it ends. Lines still waiting in the agent's queue when a tour starts are held back too (`waitingRef`), then `clearSteps()` empties the queue; the step that is running is left to complete, and its gesture is skipped. The click menu stays closed, the idle tricks pause, and the saved position is not written during a tour. A right-click or "Hide until reload" pauses the tour.
- Add-on tours (`BUDDY_TOURS` in `buddyTourSteps.ts`): `main` (the walkthrough), `mc118` (MeshCore 1.18 companion) and `meshcomod`. Each has its own localStorage key (`buddyTourStorageKey`: `rtfm-buddy-tour` for `main`, `rtfm-buddy-tour-<id>` for the others) and its own paused stop; one runs at a time (`getRunningBuddyTour`), and starting another leaves the first paused. Stop ids are unique over all tours (`buddyTourOfStep`). `getBuddyTourState(tour)` defaults to `main`, so the walkthrough API is unchanged.
- Radio features: `BuddyHost` passes `radio_device_info` (`cli_supported`, `is_meshcomod`, `companion_filter_supported`) and the cached `useMeshcomodConfig` CAD flag to `noteBuddyTourRadio`. Features only switch on during a page load, so a reconnect does not take stops away halfway. `isBuddyTourAvailable` gates an add-on tour (`mc118` needs `cli`, `meshcomod` needs `meshcomod`); stops use `needs` (`channel`, `cli`, `cad`, `filter`, `contact`, `sensor`, `repeater`, `meshcomodContact`, `apprise`) and `buddyTourStepsFor` leaves out a stop with a missing need. The first time a feature is seen and the tour has no stored status, it is stored as `offer`.
- Cards: `getBuddyTourOffer` returns the first tour in `BUDDY_TOUR_IDS` that is `offer` and available. Once a card has been on screen (`cardTour`), no other tour's card shows on that page load, also not after its tour ended. The `main` card renders alone (fresh install, no buddy loaded); an add-on card renders next to an active buddy. After "Not now" or "Don't ask again" on any card no other card shows on that page load.
- Contacts (`pickBuddyTourContacts`): the most recently heard companion with a full key (never meshcomod's command contact, key prefix `4d455348434d` = "MESHCM", which RTFM-EV lists as an ordinary companion), the most recently heard sensor and repeater, and that command contact. Pages `contact`, `contact-info`, `sensor`, `repeater` and `meshcomod-contact` open them; `settings:<section>` opens (and on a phone unfolds) any section of Settings; `radio-settings` opens Settings > Radio and calls `requestSettingsSection('radio')` (`utils/settingsNavigation.ts`) so the phone layout, a list of folded sections, unfolds it.
- Anchors of the add-on tours (`BUDDY_ANCHORS`): `cli-radio` (`CompanionCliConsole` with the radio target), `chat-cli-toggle` and `chat-cad` (`ChatHeader`), `contact-remote-cli`, `sensor-panel`, `settings-meshcomod`, `cfilter` (the filter card's heading row: the card is taller than a screen and an anchor whose centre is off screen does not count), `cfilter-counters`, `cfilter-backup`.
- Not observable in jsdom: the travel itself and the layout. A hidden browser tab freezes CSS transitions (the buddy's box stays at its start while `style.left` already has the destination), so check movement in a visible window.

#### What's new after an update (`buddy/whatsnew/`, the `whatsnew` tour)

The fourth tour: the visible changes this browser has not had yet. A stop is one file, so parallel branches never conflict.

Adding a stop (every visible change gets one, next to its `changelog.d/` file; leave out what has no screen):

1. Create `buddy/whatsnew/YYYY-MM-DD-<slug>.ts` with `export default { page, anchors, needs, title, text } satisfies WhatsNewEntry`. `import.meta.glob` picks it up; there is no list and no locale key. The file name is the id browsers remember, so never rename or reuse one that shipped (a rename offers it to everybody again).
2. `title` and `text` are `{ en, nl, de }`, two or three short sentences: what it is, where it is, what to watch out for. Name buttons exactly as the UI does in that language.
3. `page` opens the screen (`BuddyTourPage`; `settings:<section>` for Settings), `anchors` lists what to point at, most wanted first, ending with something a phone shows too. Every `SettingsBlock` is an anchor by itself: `settingsBlockAnchor('<block id>')`. `fanoutAnchor('<type>')` is the group of one integration type, `BUDDY_ANCHORS.serverLogin` the heading of the repeater / sensor / room login form. Anything else gets an id in `BUDDY_ANCHORS` and `data-buddy-anchor` on the element. A stop never opens a composer or form, types or sends.
4. `needs` for what the screen cannot do without. Such a stop is left out, not counted on the card and not marked seen, so it is offered once it applies.
5. `test/buddyWhatsNewStops.test.ts` checks the file name, the three languages and the anchors. Look at the stop in a browser at desktop width and 390 px.

How it works (`buddyTour.ts`, section "What's new"):

- Seen ids: localStorage `rtfm-buddy-whatsnew-seen`, read again on every use and written as a union, so two tabs do not undo each other; ids that are no longer in the build are dropped on write. No version or commit is compared. Unreadable localStorage: no card (it could never be answered for good).
- Fresh browser: `buddyTourBoot.ts` stores the marker `fresh` there, and `buddyTour.ts` turns it into every id of the build as soon as it loads.
- A run (`WhatsNewRun`) is fixed when it starts: from the card the unseen stops, from the User Guide or the buddy menu the newest ones; at most `WHATS_NEW_CAP` (8), oldest first. `more` holds the older unseen ones that did not fit; the last stop counts them. A stop is seen when passed with Next; ending marks the whole run and `more`.
- Paused: `rtfm-buddy-tour-whatsnew` also stores `run` and `more`. Without news it resumes the same run and there is no card. With stops the run does not cover, the card returns and both ways in start a run of everything unseen.
- `BuddyHost` passes what the setup can show to `noteBuddyTourContext`, and only once the contacts, channels (`useInitialAppData` returns that) and health are in. Until then there is no card: answering it early would leave out stops that can be shown a moment later. The count on the card follows it.
- Switch: `rtfm-buddy-whatsnew-off`, `WhatsNewSetting` (Settings > Appearance, theme block). It is outside `BuddySettings` because the card also comes when no buddy is available. Mute and quiet hours do not hide the card.
- Tests that render `BuddyHost` for something else mock `whatsNewStops` to `[]`, or the card of the current build gets in the way.
- `useReloadAfterUpdate` offers the reload when the server changed under an open page; the card comes after that reload. Do not add a second notice.

### Initial load + realtime

- Initial data: REST fetches (`api.ts`) for config/settings/channels/contacts/unreads. `index.html` starts the first of them before the bundle loads (`window.__prefetch`, read by `prefetch.ts`). The recent raw packets that seed `stores/rawPacketStore.ts` are not needed for the first screen: `useInitialAppData` requests them after the contacts are in and the page is idle (the chat popup never does).
- WebSocket: realtime deltas/events.
- On reconnect, the app refetches channels and contacts, refreshes unread counts, and reconciles the active conversation to recover disconnect-window drift.
- On WS connect, backend sends `health` only; contacts/channels still come from REST.

### New Message modal

`NewMessageModal` resets form state on close. The component instance persists across open/close cycles for smooth animations. "Try decrypting stored packets" is on by default on the channel tabs (private, hashtag, bulk; it is local work, nothing goes on air) and off on the contact tab; switching tab resets it to that tab's default.

The Contact tab's **Paste analyzer link or public key** field (`parseContactPaste` in `utils/analyzerLink.ts`) fills the key from a bare 64-hex key, an `#add-contact` link (key and name), or a node link of a configured analyzer site: `matchNodeLookupUrl` reverse-matches the site's `node_url_template` (template text literal, scheme http or https, case-insensitive, optional trailing `/`, `?`, `#` or `&` part). A link that matches no site gives an inline message; no key is guessed out of it. The field only fills the form; `analyzerSites` comes from `AppSettings.analyzer_sites` via `newMessageModalProps`.

Channel share links (`utils/channelShare.ts`, the MeshCore `meshcore://channel/add` form) are built and parsed in the browser only; `addSharedChannel` is the one import path, used by the private channel tab's **Channel link** field (`onImportChannelLink`) and by `ChannelLinkToken` in chat. It never touches a channel that already has the key, and refuses a `#` name with a foreign key, because `POST /channels` derives a `#` channel's key from its name. Never log a link: it holds the key.

The "Contact link" tab only renders when `onImportContactUri` is passed (App wires `handleImportContactUri` from `useContactsAndChannels`). It checks the `meshcore://` prefix locally, then `api.importContactUri` (`POST /contacts/import-uri`) does the real validation (hex, ADVERT, signature) and the radio import; the backend error is shown inline and the dialog stays open. On success the contact list is refetched and the imported contact's conversation opens. The historical-decrypt checkbox is hidden on this tab.

### Message behavior

- Outgoing sends are added to UI after the send API returns (not pre-send optimistic insertion), then persisted server-side.
- Backend also emits WS `message` for outgoing sends so other clients stay in sync.
- ACK/repeat updates arrive as `message_acked` events.
- Outgoing channel messages show a 30-second resend control; resend calls `POST /api/messages/channel/{message_id}/resend`.
- Byte limit: `MessageInput` does not send while the text is over the limit the counter shows (`overHardLimit`: Send disabled, Enter and form submit ignored, `aria-invalid`, hint `chat_too_long_to_send`). The firmware truncates an over-limit channel message (stored text then differs from on-air text and its echo is not recognised) and refuses an over-limit DM. A message that exactly fills the limit is sent. The count is taken on the trimmed text (what is sent), and the mobile counter appears past 100 bytes, not characters.
- Override dialogs (`ChannelFloodScopeOverrideModal`, `ChannelPathHashModeOverrideModal`) await `onSetOverride` and close only when it does not resolve `false`; the `useConversationActions` setters resolve `false` on a failed save (after their error toast), so the dialog stays open with the input kept. Buttons are disabled while saving.
- Server passwords (`useRememberedServerPassword`): `persistAfterLogin` stores the password exactly as typed (spaces kept) and is called only when the login resolved `true` (`useRepeaterDashboard.login` / `loginAsGuest` and `RoomServerPanel.performLogin` return whether the server confirmed it). A rejected or unconfirmed attempt never replaces a remembered password.
- Repeater and sensor dashboards survive a reload through `utils/repeaterLoginMemory.ts`: public keys only, confirmed logins only, at most 20, dropped on a failed or unconfirmed login, on **Log in again** and when another radio identity connects (`useRadioControl` publishes `config.public_key`). Restoring sends nothing over RF. Room servers are not covered.
- Sidebar unread badges: a DM row is red when it has unread messages; a room row, like a channel, only for a mention (`highlightUnread` in `sidebar/SidebarConversationRow.tsx`).
- `api.ts` `fetchJson`: a non-JSON error body is kept only when it is short plain text (`plainErrorText`); an HTML page (a proxy's 524 and the like) becomes `Request failed (HTTP <status>)`, with a "did not answer in time" note for 502/503/504/520/522/524.
- Build: production builds have no source maps; `FRONTEND_SOURCEMAP=1 npm run build` makes a debug build with them.
- Unread summary: `ChannelUnreadSummaryBanner` (above the message list in `ConversationPane`) asks `api.summarizeChannelUnread(key, after)` once per channel open and renders nothing when the server returns no summary, unless it carries an `error_code` (a provider other than Ollama failed), which shows as text through `LLM_ERROR_KEYS` (`utils/llmProvider.ts`). `useChannelUnreadMarker` captures `summarizeAfter` (the channel's `last_read_at`) together with the unread marker, because opening the channel also marks it read, and passes `unreadSummaryAfter` only when `appSettings.ollama_enabled`. The banner's key must differ from the `MessageList` key (the conversation id): a shared key remounts it on every render and sends a request each time. Settings live in `settings/UnreadSummarySettings.tsx`: provider choice, the notice that messages leave this computer, and a write-only key field that saves the key together with the address it is for.
- Translate: `MessageList` gets `translateEnabled` (App: `llmReady(appSettings)` in `utils/llmProvider.ts`, through `ConversationPane`) and offers `onTranslate` in `rowActionProps` (not on rich payloads or reactions). `useMessageTranslations(locale)` (`components/MessageTranslation.tsx`) keeps per-message state for the list (`loading` / `done` / `error`) and calls `api.translateMessage(id, locale)`; `MessageTranslationBlock` renders it inside the row's `preview` slot, under the text in all three layouts. The translation is plain text (no markup, links or mentions: it is model output from untrusted mesh text). The second click on the action, or the cross, hides it; the server caches answers, so asking again is cheap. Errors map by the server's `code` (`LLM_ERROR_KEYS`), else by status: 502 unreachable, 409 not configured, 422 no text.
- Send compressed (SMAZ): the `Shrink` button in `ChatHeader` (`overflow(...)`, shown when `canSendSmaz`) stores the choice per chat in localStorage (`utils/smazSendPreference.ts`, `remoteterm-smaz-send`, `getStateKey` keys, off by default). `ConversationPane` passes it to `MessageInput`, which calls `onSend(text, true)`; the server decides what is compressed.
- Contact region: the chat header globe and `ChannelFloodScopeOverrideModal` (`kind="contact"`) also serve contact conversations; `useConversationActions.handleSetContactFloodScopeOverride` calls `api.setContactFloodScopeOverride` and merges the returned contact.
- Unconfirmed sends: an outgoing message with `send_status === 'unknown'` and `acked === 0` gets a warning mark in front of the normal status (`chat_send_unconfirmed_title`). The radio never answered the send command, so the message may or may not be on air; the channel status/resend control next to it still works.
- Failed DMs: an outgoing DM with `failed_at` set and `acked === 0` shows a red "Failed" marker instead of the pending `?` (`acked > 0` always wins, so a late ACK shows as delivered). WS `message_failed` sets `failed_at` via `useConversationMessages.receiveMessageFailed`. `MessageRowActions` gets an `onRetry` (Retry button) only for such rows; `useConversationActions.handleRetryDirectMessage` calls `POST /api/messages/direct/{message_id}/resend`, removes the failed row (`removeMessage`) and adds the new copy. Other clients drop the failed row on WS `message_deleted`. Retry transmits over RF.
- Conversation-scoped message caching now lives inside `useConversationMessages.ts` rather than a standalone `messageCache.ts` module. If you touch message timeline restore/dedup/reconnect behavior, start there.
- `contact_resolved` is a real-time identity migration event, not just a contact-list update. Changes in that area need to consider active conversation state, cached messages, unread state keys, and reconnect reconciliation together.
- Deleting a message (`MessageRowActions` "Delete", after a `useConfirm()` question) calls `DELETE /api/messages/{id}` then removes it locally via `useConversationMessages`' `removeMessage` (active list + `conversationMessageCache`, any conversation). The backend's `message_deleted` WS event drives the same removal in every other open tab and re-fetches unread counts (`refreshUnreads`) rather than reproducing the count/first-unread-boundary math client-side. Local only; nothing is sent over RF.

### Visualizer behavior

- `VisualizerView.tsx` hosts `PacketVisualizer3D.tsx` (desktop split-pane and mobile tabs).
- `PacketVisualizer3D.tsx` is now a thin composition shell over visualizer-specific hooks/components in `components/visualizer/`.
- Soft links (plan 16): `useVisualizerData3D` passes `useSoftResolutions()` into `buildPacketNetworkContext({ softLinks })`. An ambiguous or unknown hop prefix the user linked (Settings > Contacts and channels, `PartialNodeSyncModal`) gets the linked node as its label and `probableIdentity` ("Probably: ..."), ahead of the advert-path guess; it stays `isAmbiguous`. `PathModal` does the same per hop ("Linked to X (soft link)", `data-testid="hop-soft-link"`) for hops with zero or several local matches.
- Message details: `MessageList` passes the message to `PathModal` (`message` prop, `MessageDetailsFields`), which renders a Details block above the routes: sender stamp vs `received_at` (never corrected; an offset of `CLOCK_OFFSET_NOTE_SECONDS` or more is shown as "ahead" or "before it was received"), hop counts, path hash size (`pathHopWidths`) and region scope (`classifyMessageScope`). Helpers in `utils/messageDetails.ts`. Hops and region are left out for outgoing messages.
- `PacketVisualizer3D` uses persistent Three.js geometries for links/highlights/particles and updates typed-array buffers in-place per frame.
- Packet repeat aggregation keys prefer decoder `messageHash` (path-insensitive), with hash fallback for malformed packets.
- Raw-packet decoding in `RawPacketList.tsx` and `visualizerUtils.ts` relies on the multibyte-aware decoder fork; keep frontend packet parsing aligned with backend `path_utils.py`.
- Raw packet events carry both:
  - `id`: backend storage row identity (payload-level dedup)
  - `observation_id`: realtime per-arrival identity (session fidelity)
- Packet feed/visualizer render keys and dedup logic should use `observation_id` (fallback to `id` only for older payloads).
- The frontend-only packet stats live on the Mesh Health > Trends "Live" tab (`PacketFeedStatsPanel`), not the raw packet feed. They track a separate lightweight per-observation session history (`rawPacketStore`) for charts/rankings, so windows are not limited by the visible packet list cap. Coverage messaging should stay honest when detailed in-memory stats history has been trimmed or the selected window predates the current browser session.

### Share cards (`share/`)

- Images and GIFs of a view for posting in public chats, drawn on a 2D canvas at 1200 x 630 (`share/cardChrome.ts` `CARD_W`/`CARD_H`). Visual on the left (`VISUAL_RECT`), text on the right (`SIDE_RECT`, drawn by `drawCardChrome`: kicker, title, quote, up to 4 figures, brand + basemap credit).
- A card is three parts: a pure model (`share/cards/<card>.ts`, unit-tested), a frame renderer that draws the whole card for a `progress` from 0 to 1 (`<card>Render.ts`; PNG = progress 1, GIF frames = `frameProgressList()`), and a hook that turns app data into the dialog's `build(opts)` (`use<Card>Share.ts`). Every card uses the one `ShareCardDialog`; its preview is exactly the file that is shared.
- Base maps come from `captureBasemap` (`share/basemapCapture.ts`): a hidden, non-interactive MapLibre map with the saved basemap and `canvasContextAttributes.preserveDrawingBuffer`, fitted to the card's points, copied out, then removed; the projector it returns is plain Mercator maths (`share/geo.ts` `mercatorProjector`). App map markers are DOM elements, so cards paint routes and markers themselves. Without a map (Hide my position, map failed, nothing located) `fitProjector` places points on a plain background.
- GIFs use `share/gifEncoder.ts` (one palette per clip, unchanged pixels transparent). Frame 1 is the finished picture so a chat preview that only shows frame 1 shows the result.
- Share and Copy image need a secure context (`share/shareActions.ts`); Download always works. Text on the card goes through `t()` like any UI string.
- Shared pieces: `renderCard.ts` (PNG + abortable GIF from any `draw(ctx, progress)`), `cardView.ts` (`prepareMapView`: basemap, plain fit or diagram; `drawCardBackground`), `marks.ts` (markers, labels that skip when they would overlap, segments, `snrColor`), `bars.ts` (bar list, sparkline), `shareBrand.ts`, `filename.ts`.
- Cards and where their Share button lives:
  - 1 message route: `MessageRowActions`, `PathModal` (dialog in `MessageList`).
  - 2 trace route: `TracePane` result header (`resultAt` is stored when a result arrives: the response has no time).
  - 3 my node's reach: `MyNodeView` radar card (`historical-stats` `neighbors_by_count`, at most 50).
  - 4 mesh summary: `MeshHealthView` header, on the tabs with a time window except Spam & bots (`GET /packets/mesh-health/heard-bins` drives the animation).
  - 5 filter results (`cards/filterResult*.ts`, `useFilterShare.ts`): 5a/5b `SnmpNodeView` filter and companion filter group headers; 5b own radio `CompanionFilterSettings` history; 5c `MeshFilterStatsPanel` ("Share as image": the panel already has a "Share" trend toggle; Spam Guard airtime from `GET /spam-guard/airtime`, only without a channel filter); 5d `HostRepeaterStatsPane` lifetime block (PNG only).
  - 6 graph: the Share button in every chart's large panel (`ChartPanelDialog`, see Chart zoom/pan). Its own layout (title and brand on top, the chart full width, legend and clock below). `cards/chartCapture.ts` copies the panel's largest SVG with every computed style inline (classes and `hsl(var(--x))` do not resolve in a detached image), drops the hover cursor, and makes an axes-only base layer by removing the Recharts series groups. The plot area is the Recharts `clipPath[id$="-clip"]` rect, else the wrapper's plot hint. `cards/chartCardRender.ts` plays the data in over the plot left to right (a pie sweeps round) in the fixed GIF length, with a clock over the visible time range; a custom SVG chart (no base layer) hides only the part of the plot still to come.
- Hide my position (cards 1-3) draws a diagram: route from fixed start to end (1), a loop out and back (2), a ring by signal (3).

### Live packet map (`map/packets/`)

- The map's "Visualize packets" feature renders with a single deck.gl overlay (`map/layers/packetDeckOverlay.ts`: one `MapLibreOverlay`, arcs + pulses + glow) in both flat 2D and tilted 3D. It replaces the former 2D canvas `particleOverlay` and the 3D-only `tracesDeck` arc path.
- deck.gl's `MapLibreOverlay` allows only ONE interleaved overlay per map (a second throws). Every deck-drawn map feature therefore shares one overlay through `map/layers/sharedDeckOverlay.ts` (`acquireDeckSlot(map, key, deck, build)`): antenna masts/patterns, neon nodes and packets are slots, drawn in `SLOT_ORDER` (antennas under neon under packets). Do not construct another `MapLibreOverlay` on the main map; add a slot key instead. Slot builders must return fresh layer instances (the overlay rebuilds them after a WebGL context restore).
- deck.gl 9 layer `parameters` use WebGPU-style names (`depthCompare`, `depthWriteEnabled`); the legacy `depthTest`/`depthMask` keys are silently ignored.
- With 3D buildings on, `map/engine/buildingHeights.ts` lifts neon nodes, packet arc ends, pulses and glows to the roof height of the building under a node (read from the rendered `buildings-3d` layer; 0 when buildings are off or below its minzoom). The flat GL node circles cannot be elevated; they stay at ground level but draw above the buildings (`setBuildings3D` anchors the extrusion below the lowest node overlay layer).
- `map/packets/` holds the framework-agnostic engine: `playbackController.ts` (a virtual clock - live follows wall time minus a smoothing buffer, replay is seekable at a rate), `packetTimeline.ts` (time-indexed buffer whose `stateAsOf(ms)` derives the render model), `packetAnimMath.ts` (pure freshness/pulse/glow/SNR math), and `clickAudio.ts` (optional geiger click). All are unit-tested without a map.
- **`packetNetworkGraph` is the single path authority** for the live map: the timeline resolves every packet's route through `buildCanonicalPathForPacket`/`ingestPacketIntoPacketNetwork`, then maps node ids to coordinates via the contact-index resolver (`resolveLinkCoord`). There is no second ad-hoc path resolver. As a solo observer, the segment touching our `self` node is drawn witnessed (solid); inferred upstream hops are faint; an unresolved hop is bridged, never placed at `[0,0]`.
- The `PlaybackBar` (`map/controls/PlaybackBar.tsx`) is a VCR (play/pause/speed/seek/Live/look-back); deeper look-back backfills via `GET /packets/recent?before_ts=`. The render loop mirrors the clock snapshot to React throttled (~150ms) so the 60fps clock does not re-render the tree.

### Line of sight (`los/`)

- `los/geometry.ts`: pure maths (great circle, first Fresnel radius, earth bulge with k = 4/3, FSPL, `analyzeProfile` with the verdict clear / fresnel / blocked from the worst clearance-to-Fresnel ratio, 60 % rule). The profile uses the flat-earth frame: bulge added to the ground, straight line between the antenna tips; only points between the ends count.
- Elevation source (app setting `los_elevation_source`, mig _186; `useElevationProfile` reads it through `api.getSettings` on every fetch, `{}` = global when that fails): `global`, `custom` (`los_custom_tiles_url` / `_encoding` terrarium or mapbox / `_max_zoom`, same tile pipeline; no URL = global), `ahn_dtm` / `ahn_dsm` / `ahn_dtm_3dbag` (`fetchAhnProfile`): `los/ahn.ts` cuts the samples into chunks of 64 and asks PDOK's AHN WCS for each chunk in EPSG:4326 with SCALESIZE about one pixel per sample (0.5 m at best); `los/geotiff.ts` reads the answer (one float32 band in strips, Deflate via `DecompressionStream`, floating-point predictor 3; anything else throws); no-data (abroad, water, DTM under buildings) takes the nearest valid pixel within 2 px, else the point is filled from the global tiles (`source.fallbackPoints`). The two ends are always the DTM ground (`fetchAhnGroundAt`, 40 m search), so antenna heights count from the ground. `los/bag3d.ts`: WFS `BAG3D:lod12` with `CQL_FILTER=INTERSECTS(geom, SRID=4326;LINESTRING(...))` (the SRID prefix is needed: the layer is RD), `b3_h_max` (NAP, like AHN) raised onto the interior points inside each footprint, a footprint between samples onto the nearest point. `ElevationProfile.source` (kind, name, surface bare / surface / buildings / unknown, notes) drives the panel's legend label and notes and the share card.
- Short paths: `minCheckDistanceM(profile.metresPerPixel, freq)` = max(4 source pixels, 10 wavelengths) (`geometry.ts`); below it the panel and the share card show `los_too_short` with no verdict, worst point, map marker or Fresnel percentage. `los/format.ts` `formatLosDistance` gives short distances decimals (under 100 m / 100 ft; `formatDistance` from there on), and the sample spacing uses `shortDigits`.
- `los/elevation.ts`: terrarium tiles (`map/engine/demTiles.ts`, shared with Wardrive's 3D view) fetched by the browser at z12, one zoom lower while a path needs more than 24 tiles (down to z8); one sample per DEM pixel, 128-1024; bilinear reads across tile edges; decoded through `createImageBitmap` without colour conversion and a canvas; tiles cached in memory per page. `fetchElevationProfile` takes an injectable tile loader for tests.
- `LineOfSightPanel` (inputs, verdict, Recharts profile) is shared by the map tool (`LineOfSightMapPanel` + `useLineOfSightMap`: draggable A/B pins as DOM markers, path + worst point as the `rt-los` GeoJSON layers, re-added on basemap switch) and `LineOfSightDialog` (contact info "Line of sight to me", PathModal per hop). While the tool is on, MapView routes node clicks to point picking (`nodeClickRef`) and the hook turns other map clicks into points.

### Virtualization (`MessageList`)

The message list is windowed with `@tanstack/react-virtual`; only the visible rows are mounted, so render cost no longer scales with conversation length. Three details are load-bearing and easy to break:

- **`scrollMargin`** is measured from the virtual spacer's offset within the scroll container, because the container carries `p-4` and can show an "older messages" banner above the rows. Without it every `scrollToIndex` with `start`/`center` lands 16–48px high, and the error shifts as the banner appears during pagination. Rows must subtract it back out in their `translateY`.
- **The bottom-pin is deferred and re-asserted** across a bounded run of frames rather than performed once, because row heights start as estimates and a single `scrollToIndex` gets undone as they converge (completely so under StrictMode's double-invoked effects). It is cancelled by a pending `targetMessageId` and by any deliberate scroll gesture.
- **`getItemKey` returns a string sentinel** for indices past the end of a shrunken list; a bare index would collide with the numeric message-id keyspace and poison the measurement cache.

jsdom has no layout engine, so none of this is observable from the vitest suite - it needs a real browser.

### Settings page

Settings are grouped by task (`settingsConstants.ts` `SETTINGS_SECTION_ORDER`): Radio, Connection, Host repeater, OpenHop (OpenHop radios), Messages and chat, Notifications and sound, Contacts and channels, Protection, Map and location, Appearance and accessibility, Integrations, Wardrive (`health.wardrive_enabled`), Data and storage, About and links. `isSettingsSectionAvailable` gates OpenHop and Wardrive for the nav (`AppShell`), the palette and the page.

- Blocks: the content still lives in the old section components ("hosts": `SettingsRadioSection`, `SettingsLocalSection`, `SettingsRadioAppSection`, `SettingsMapSection`, `SettingsDatabaseSection`, plus whole components wrapped in `SettingsModal`). Each top-level group is a `<SettingsBlock id="...">`; `settingsRegistry.ts` says which section shows it. A section mounts the hosts it needs (`settingsHostsFor`) under `SettingsBlockFilter`, so a host can be mounted by several sections and shows only that section's blocks. Without a filter (a host rendered alone, as in its own tests) every block renders. A new setting goes in an existing block, or in a new `SettingsBlock` plus a registry entry; `settingsRegistry.test.ts` fails when an id is in one place only or a key is missing in EN/NL/DE.
- Scope: each registry entry lists `scopes` (`browser` = localStorage, `server` = app settings or another server API, `radio` = a radio command), checked against the code that saves it. `SettingsBlock` shows them with `SettingsScopeBadge`; a row whose scope differs from its block (battery chemistry, extra ACKs) carries its own badge.
- Search: the bar at the top of the page filters blocks by section name, block title and the registry `searchKeys` (labels and descriptions), translated with the active `t`, case and accent insensitive, every word must match (`searchSettings`). A hit opens its section (desktop: `onSectionChange`; phone: expands it) and scrolls to `#settings-block-<id>` with a short outline (`.settings-block-flash`). Add the label and description keys of a new control to its block's `searchKeys`.
- Save feedback: `SettingsModal` wraps `onSaveAppSettings`, `onSave` and `onSetPrivateKey` with `useSettingsSaveTracker().track`, which hands the same promise back, so callers, toasts and `markSettingsSaveErrorHandled` behave as before; the indicator next to the search field reads Saving... / Saved (2.5 s) / Save failed. Saves that do not go through these props (fanout, distress, node watch, SNMP agent, ...) keep their own toasts and do not drive the indicator.
- Unsaved guard: `AppShell` wraps itself in `SettingsUnsavedProvider` and routes section changes, Back, the status-bar Settings toggle, buddy jumps and the phone drawer's conversation pick through `useSettingsLeaveGuard()`, which asks with `useConfirm()` while any form reported `useSettingsUnsaved(id, true)`. Collapsing a phone accordion section asks too. Every form with its own Save button reports (give a new one a `useSettingsUnsaved` call; controls that save on change need nothing): radio config, private key, messaging/flood and advert interval, radio notes, OpenHop connection, map home point, LOS custom tiles, tile cache limits, the fanout editor, the channel set editor, clock-ahead limit, name filter, team beacon, SNMP agent, analyzer site edit row, wardrive calibration and analyzer region, host repeater (an untouched region pre-fill does not count) and the OpenHop policy, rule, radio, MQTT, plugin settings and CAD forms. Dialogs are modal and do not report. A section with its own sub-navigation wraps it in `SettingsUnsavedScope`, so `useSettingsLeaveGuard()` called inside only asks about edits the switch would drop (OpenHop tab rows and its Plugins pane); such `PageTabs` use `activationMode="manual"`, or the focus returning to the clicked tab asks again. Browser back/forward and a typed hash go through `useSettingsHistoryGuard` (`AppShell`): it puts the settings hash back, stops the app's `popstate` listeners and asks; "discard" calls `history.back()`. It listens from module load because browsers call `window` listeners in the order they were added. `useAppShell` closes settings on `popstate` one tick later, after the conversation router has read the hash.
- Loading: `SettingsModal` imports each section component with `lazy`, so opening Settings loads the shell and the sections on screen. Search reads only `settingsRegistry.ts`, which holds no section code. A search hit keeps looking for its block for up to 5 s while the section loads. Tests that read a section synchronously show each section once first (see `settingsModal.test.tsx`).
- Hash and aliases: `#settings/<section>`; `parseHashSettingsSection` resolves the old keys through `LEGACY_SETTINGS_SECTION_ALIASES` (`local` > `appearance`, `radio-app` > `contacts`, `fanout` > `integrations`, `database` > `data`, `handy-info` > `about`), and `useAppShell` rewrites the hash to the current key.

### Radio settings behavior

- `SettingsRadioSection.tsx` surfaces `path_hash_mode` only when `config.path_hash_mode_supported` is true.
- `SettingsRadioSection.tsx` also exposes `multi_acks_enabled` as a checkbox for the radio's extra direct-ACK transmission behavior.
- Advert-location control is intentionally only `off` vs `include node location`. Companion-radio firmware does not reliably distinguish saved coordinates from live GPS in this path.
- The advert action is mode-aware: the radio settings section exposes both flood and zero-hop manual advert buttons, both routed through the same `onAdvertise(mode)` seam.
- Mesh discovery (the Tools > Mesh Discovery view, `#mesh-discovery`) is limited to node classes that currently answer discovery control-data requests in firmware: repeaters and sensors. Sweep state lives in `useRadioControl`, so the last result survives navigation. The same view hosts repeater region discovery (formerly in Settings > Radio), which prefers repeaters from the last sweep and saves added regions straight to `known_regions`. An Advert panel at the top of the view has Direct (0 hop) and Flood advert buttons; both call `useRadioControl.handleAdvertise` (`POST /api/radio/advertise` with `mode` `zero_hop` / `flood`), the same handler as Settings > Radio > Send Advertisement, which stays where it is.
- Frontend `path_len` fields are hop counts, not raw byte lengths; multibyte path rendering must use the accompanying metadata before splitting hop identifiers.

### Temporary radio settings

- `utils/tempRadio.ts` is the browser copy of the session (`TempRadioState`), scan state, contact sightings and per-contact profiles (external store like `utils/botLists.ts`). `loadTempRadio()` runs on start and WS reconnect; WS events `temp_radio_state`, `radio_scan_state`, `contact_radio_sighting`, `contact_radio_profile` update it; `temp_radio_dropped` goes through `notifyTempRadioDropped` and the banner toasts it. `setCurrentRadioStamp(config.radio)` (App) and `useNormalStamp()` give "normal" settings: the session's `original` while active.
- `TempRadioModal` (opened from `ChatHeader`, channels and DMs, disabled without a connected radio): Switch tab (preset via `hooks/useRadioPresetList`, custom fields, region, duration + unit, "Make this my new normal" = `updateRadioConfig`, opt-ins via `TempRadioOptInFields`) and Scan tab (`TempRadioScanTab`). `TempRadioBanner` is mounted under the StatusBar in `AppShell` and above the popout status line.
- Pills: `components/RadioSfPill.tsx` (`MessageSfPill` for messages and packet rows, `ContactSfPills` in sidebar rows and the contact info pane). Rules in `utils/radioSf.ts`.
- SF filters: `MessageList` (`hiddenRadioSfs` / `onHiddenRadioSfsChange`, server setting `hidden_radio_sfs`, 0 = no stamp), `usePacketFilters` (`enabledSfs`, buckets `SF5`..`SF12` + `Unknown`; Packet History sends `radio_sfs`), Sidebar "Heard on" select (localStorage `rtfm-sidebar-contact-sf`).
- OpenHop: App sets `setTempRadioSupported(!health.radio_device_info.is_openhop)`; `useTempRadioSupported()` disables the header button (reason in the title), hides the DM contact switch/toggle and the section's Switch now.
- Per-contact: `ContactRadioProfileSection` in `ContactInfoBody`; `ChatHeader` shows an `SF<n>` switch button and an auto-switch toggle for a DM contact with saved settings.

### Radio identities (plan 18)

- `RadioIdentityPrompt.tsx` (mounted in `AppShell`) opens while `health.radio_identity.status === 'pending'`. `new_key`: new radio, or "replaces" an earlier radio that is not already replaced, with carry-over checkboxes (stats, owned nodes, note). `legacy_history`: whether pre-tracking history belongs to this radio. "Decide later" hides it per browser session (`sessionStorage`); it never blocks the app. The answer form (`RadioIdentityResolver`) is reused by `settings/RadioIdentitiesSettings.tsx`.
- Settings > Connection > Radios (`RadioIdentitiesSettings`) lists every radio with pending answers, the replacement link (carry-over toggles, undo) and a note. Every radio except the current one has **Remove radio**: a confirmation dialog with a checkbox (off by default) to also delete that radio's stat history (`api.removeRadio(id, deleteStats)`). It also renders when no radio is connected (`SettingsModal` "Radio is not available" branch).
- My Node charts read the active radio's lineage by default; `RadioStatPicker` (only when there is more than one radio or unassigned history) passes a `RadioStatFilter` to `api.getBatteryRange` / `getNoiseFloorHistory` / `getAirtimeRange`. With a filter set, live windows read from the DB instead of the in-memory samples.
- The sidebar Owned section matches `owner_key` against `ownPublicKey` plus `health.radio_identity.owned_keys`.

### Host repeater section (`components/settings/hostRepeater/`)

- Own settings section `host-repeater` (after `connection`), rendered from `SettingsModal`, which passes `floodScopeRegions` (`floodScopeRegions.ts`: app `flood_scope` + channel overrides, `#` stripped) and repeater contacts.
- `HostRepeaterRegions` edits the region map (`regionTree.ts` for tree order, parent choices and mapping a repeater region dump). An empty saved list is pre-filled in the draft only. The import calls `api.repeaterRegions`, which transmits, so it sits behind `useConfirm()`; tests mock it (`test/confirmMock.ts`).

- `HostRepeaterSettings` edits one versioned settings document (`useHostRepeater`): validate via `POST .../validate`, then `PUT .../settings` with the loaded `version`; a 409 reloads. A WS `host_repeater` event reloads when there are no local edits, otherwise it shows a reload notice. On OpenHop radios it renders a disabled checkbox and a note only (no requests).
- Policy rules reuse `OpenHopPolicyEngineCard` / `OpenHopPolicyRules`; the condition builder takes an optional `vocabulary` (fields/operators) so the host's field list differs from the OpenHop API's. `HostRepeaterStatsPane` polls `GET .../stats` every 5 s while shadow mode is on. The host vocabulary adds `channel_name`, `region`, `path_first`, `path_last`, `path_string`, the `matches` operator and `ruleGates: true`, which makes `OpenHopRuleForm` show the match-probability / throttle / throttle-budget inputs (stored as `then.prob`, `then.throttle_seconds`, `then.throttle_key`; blank inputs are omitted from `then`). The OpenHop API section passes no `ruleGates`, so its form is unchanged. `OpenHopPolicyRules` takes optional `ruleStats` (`policy_matches`, `policy_passes`, `saved_airtime_by_rule` from the stats poll) and renders hits / passes / saved airtime plus `prob` / `throttle` badges per rule. `FIELD_SPECS` in `OpenHopConditionBuilder.tsx` gives each known field a value type, its operators (filtered against the vocabulary) and an optional value picker (`route_type`, `payload_type`, `path_hash_size`, `mode`, booleans). The per-field operators mirror OpenHop's own editor: `greater_or_equal` / `less_or_equal` only on `payload_length`, `hop_count`, `rssi` and `snr` (`RANGE_OPS`); the other numeric fields get `NUMBER_OPS` (no `>=` / `<=`); `channel_hash` gets `equals` / `not_equals` / `in`; the text fields (`channel_message_body`, `channel_sender`, `payload_hex`) get `TEXT_OPS` (no `in`; `matches` only reaches the host vocabulary). Operators are listed in the field's own order (`operatorsFor`), which is OpenHop's: text fields start with `contains`, and the first operator is what a row falls back to when its field changes. A stored operator the field does not offer stays selectable (`withCurrent`). Values are stored as JSON numbers / booleans for numeric and boolean fields because OpenHop's `PolicyEngine._compare` uses plain `==` (no coercion); group refs (`@...`) and unparseable input stay strings. The default (OpenHop API) field list mirrors OpenHop `repeater/engine.py` `policy_context` plus `policy_engine.py` `_get_field_value`. The rule form owns Match all / Match any (next to Action, OpenHop's own layout) and edits `if` as a `ConditionGroup` (`toConditionGroup` / `fromConditionGroup`); `OpenHopConditionList` renders the flat rows (remove / reorder; order matters, `all` short-circuits, so cheap fields before `channel_message_body`). `fromConditionGroup` drops empty rows and stores `{}` instead of `all: []` (OpenHop: `all([])` is true, so it would match every packet). OpenHop's `_rule_matches` only evaluates one level; a nested group reaches `_condition_matches` as `None == None` and always matches, so the editor never creates nested groups and shows a warning on legacy ones for the OpenHop API vocabulary.
- Phase 4: Timing also edits `rx_delay_base` and `use_score_for_tx`; an own **Advert limiter** block edits the per-node token bucket (`advert_*`). `HostRepeaterStatsPane` renders the receive-hold percentiles (`rx_delay`), the advert limiter counters and a **Lifetime totals** block; its `onReset(lifetime)` maps to `api.resetHostRepeaterStats(lifetime)` (`POST .../stats/reset?lifetime=true`). The stats fields are optional in `HostRepeaterStats` so older fixtures stay valid.
- Filter templates: `HostRepeaterFilterTemplates` (top of the DMC filter block) with `src/filterTemplates/filterTemplates.ts` (check, `applyTemplate`, undo, the shipped `spam-*.json`). The format is the Dutch MeshCore toolbox's `dmc-filter-template` version 1 and the shipped files are copies: change them there first. A template only patches the draft (`TEMPLATE_KEYS`); watched channels, their keys, `filter_allow` and `filter_acl_bypass` stay. The filter from before the last saved template is in localStorage `remoteterm-host-repeater-template-undo`. A new host filter setting goes in `SUPPORTED` / `UNSUPPORTED` and `applyTemplate`. `NameFilterSettings` derives its persona patterns from the same file.
- DMC filter sync: `HostRepeaterFilterExtras` (inside the DMC filter block) edits `filter_dryrun`, `filter_advert_hours`, `filter_age_minutes`, `filter_paths` (Block button, hex 1-4 bytes), sender / text rules (`RuleList`: pattern, seconds, share %) and the `filter_watch` list, with per-prefix / per-rule counters from `stats.filter`. A **Neighbour poll** block edits `neighbor_poll_enabled` (transmits; label says so) and `neighbor_poll_interval_hours`. `HostRepeaterStatsPane` adds `FilterDetail` (totals, saved airtime, malformed reasons, top sources, advert cache) and `NeighbourDetail` (poll summary + neighbours table); `dryrun:<reason>` stats keys render as "Dry-run: <reason label>".
- Fanout (`settings/fanout/MqttCommunityConfigEditor.tsx` `CommunityTopicControls`): `publish_filter` + `filter_interval_ms` (seconds in the UI, 60-600) and `publish_own_neighbors`, all default off.
- Community MQTT also has `CommunityPacketTypeFilter` (16 payload type checkboxes under "Publish packets", names are protocol identifiers in `PAYLOAD_TYPE_NAMES`, none ticked = all), the offline queue toggle + "Most packets kept" (`offline_queue`, `offline_queue_max`, 1-5000, defaults on / 500, constants mirror `app/fanout/mqtt_community.py`) and `listen_broker_errors` (default off). Mesh Trends' MQTT broker table shows "N waiting, M dropped" under the status when `queued` or `queue_dropped` is above 0.

### Soundscape

- Generative music from the packets the radio hears. `soundscape/rules.ts` maps raw-feed payload type names to seven voices (`advert`, `channel`, `direct`, `ack`, `route` = Path/Trace, `request` = Request/Response/AnonRequest, `other`), each with a loop length that never lines up with the others; a voice's light uses `typeColor` of its first type. Nine moods (chords, key, tempo of a named reference piece; never its melody). SNR sets a phrase's note (`snrShare`), hops lengthen its echo.
- `soundscape/feed.ts` reads `getRawPacketStatsSession().observations` (payload type, SNR, `pathTokenCount`, `sourceKey` are already decoded there), so packets are not decoded twice. It takes its place at the newest observation and never replays the backlog.
- `soundscape/controller.ts` is a module-level store (`useSoundscape`, `useSyncExternalStore`): it outlives page changes, lazy-loads `engine.ts` (the header button preloads it on hover/focus so the click can create the AudioContext), and opens the feed only while playing. Mood, volume and bed persist in localStorage `rtfm-soundscape`; whether it plays is never stored (autoplay policy). App passes contacts in with `setSoundscapeContacts`; a packet whose `sourceKey` is a contact with a position (`getEffectiveLocation`) is placed there in stereo and on the light field, others at random.
- UI: `SoundscapeMenu` sits in `StatusBar` outside `showControls`, so the Atlas strip has it too. `SoundscapeView` (conversation type `soundscape`, hash `#soundscape`, sidebar tool key `soundscape`) draws the light field on a canvas, shows counts per voice, and goes full screen with a bar that fades after 4 s idle. Strings are `soundscape_*`; mood names are proper names and stay untranslated.
- Tests: `soundscapeRules.test.ts`, `soundscape.test.tsx` (engine against a Proxy fake AudioContext for every mood, feed, menu and page). How it sounds cannot be tested headless.

### Performance page

- Tools page `PerformanceView` (conversation type `performance`, hash `#performance`, sidebar tool key `performance`, icon `Cpu`). Polls `api.getPerfSnapshot()` every 5 s and `api.getPerfHistory(range)` every 5 s up to `1h` and every 60 s for longer ranges; both stop while `document.hidden`. Tab and range persist in localStorage (`rtfm-perf-tab`, `rtfm-perf-range`).
- `components/performance/`: `perfTypes.ts` (the API shapes), `perfFormat.ts`, `PerfCharts.tsx` (`PerfSeriesChart` on `ZoomableChart`, so every chart has the "+" panel; `Sparkline` for tiles), `PerfSections.tsx` (health strip, tiles, pipeline, tasks with the 24 h strip, stalls with stacks, database, outputs, routes, radio, logs). Overview shows each card trimmed (`limit`); the other tabs show the full card.
- Strings are `perf_*`; health reasons are `perf_reason_<key>` and loop states `perf_loop_state_<state>`, keyed by what the backend sends.

### Spam Guard

- Tools page `SpamGuardView` (conversation type `spam-guard`, hash `#spam-guard`, sidebar tool key `spam-guard`). The sidebar row and its Customize entry only exist while `appSettings.spam_guard_enabled` is on (`Sidebar` prop `spamGuardEnabled`).
- `useSpamGuard` holds the page state: `GET /spam-guard`, refetched (debounced) on the WS `spam_guard` event via `utils/spamGuardEvents.ts` and on a 30 s poll; `action(op, args, messageId)` and `save(settings)` (versioned, reloads on 409).
- Tabs live in `components/spamGuard/`; their order and i18n keys are in `spamGuardTabs.ts` (`SPAM_TABS`): one tab per protection function right after Overview, then Messages, Spam sources, Bot lists, Settings and (OpenHop only) Policy. The settings draft is `useSpamSettingsForm` (a hook in `SpamGuardView`'s inner `SpamGuardPanels`, above the tabs, so an edit survives a tab switch and one Save stores every tab's edits); `SpamTunableList` renders a tab's tunables and `SpamSaveBar` the Save bar (always on the form tabs in `FORM_TABS`, elsewhere only while the draft is dirty). `spamGuardTunables.ts` has `TAB_TUNABLES` (every tunable by the tab that shows it) and `SHARED_TUNABLES` (a tunable several functions read, listed on each of their tabs as one value with a "shared" note: `long_window_seconds`, `block_ttl_seconds`). `SpamOverviewTab` (mode, pause, sensitivity, the `auto_protect` tunable, `SpamLockdownSection`, health including the OpenHop rule sync state `health.sync_state`, last check and repair count, totals, CSS bar charts; hour of day arrives in UTC and is shifted to local time), `SpamBlocksTab` (active blocks, routine duplicate-suppression blocks stay hidden behind a checkbox; the `max_total_rules` tunable), `SpamChannelsTab` (protected channels, see below), `SpamExceptionsTab` (`SpamKnownPeopleCard`, the exception lists, the known-people tunables), `SpamFunctionTabs.tsx` (`SpamRepeaterTab` with `SpamHeldSection` and `SpamManualHopBlock`, `SpamTextTab` with `SpamManualTextBlock`, `SpamDuplicatesTab`, `SpamNamesTab`), `SpamMessagesTab`, `SpamSourcesTab` (every source of the last 7 days, no cap; candidates are every repeater contact whose key starts with the route code; `SpamSourcesMap` is lazy-loaded), `SpamSettingsTab` (profiles, evidence log, rules preview, resets). In the draft a tunable equal to its preset or default value is not stored as an override. `SpamChannelsTab`: protected channels are a list with a remove button plus a search over the stored channels that are not protected yet; every protected channel has a "Block listed bots here" checkbox (`drop_bots`, left out means on) that decides whether the bot lists' Block forwards makes a rule on it, and a "Detect spam here" checkbox (`detect`, left out means on) that, unticked, makes it a bots-only channel the detector does not read; on an OpenHop backend a protected private channel gets an "Also enforce on the OpenHop node" checkbox that sets `share_key` after a `useConfirm()` question, because that copies the channel key to the node. Private is `state.private_channels` for a saved channel and a guess from the channel list for one being added. The Settings tab's reset section runs the `reset_learned` and `reset_settings` actions after a `useConfirm()` question. `SpamEvidenceSection` sits in the Settings tab: download links for the evidence log (`api.spamGuardEvidenceUrl(days, scramble)`) and a replay of the stored log or an uploaded file against the unsaved draft (`api.replaySpamGuard`), with the outcome listed. The `evidence_log` and `evidence_days` tunables are the Settings tab's entry in `TAB_TUNABLES`. `spamGuardTunables.ts` lists every tunable; its strings are `spam_set_<key>_label` / `_help` / `_risk`. `spamGuardText.ts` words block reasons and activity entries from the backend's codes.
- Chat: `MessageList` props `spamGuardEnabled`, `hideSpam`, `onHideSpamChange`, `onSpamFeedback`. With the feature off nothing is hidden or marked, whatever `hide_spam` says. `MessageRowActions` gets `onMarkSpam` / `onNotSpam`. It also gets `onAddToKnown` (UserPlus, "Add to Known people") on incoming channel messages with a sender name while Spam Guard is on; it posts `add_known` to `/spam-guard/action`. `useRealtimeAppState` treats a hidden spam message like a muted one and applies the WS `message_spam` event (`useConversationMessages.receiveMessageSpam`). A message with `duplicate` (caught by duplicate suppression) gets a muted Duplicate chip, hidden only with `hideDuplicates` on (`onHideDuplicatesChange`, `app_settings.hide_duplicates`, the Hide duplicates box after Hide spam; own messages stay, unread counts do not follow it); `message_spam` carries `duplicate` only when that marker changed too.
- Policy tab: with an OpenHop radio (`health.radio_device_info.is_openhop`, passed by `ConversationPane`) `SpamGuardView` has a `policy` tab that renders `OpenHopPolicyPane` unchanged. `SettingsOpenHopSection` leaves its Policy pane out while `appSettings.spam_guard_enabled` is on and shows `openhop_policy_moved`.
- Packet feed: `RawPacketList` shows date and time on every card and, when `packet.policy` is set, the deciding OpenHop rule (`packet-policy`, red for a drop). `usePacketFilters.hideMalformed` (localStorage `remoteterm-packet-feed-hide-malformed`) hides packets with `packet.malformed`; `PacketFilterModal` shows the toggle only when `onHideMalformedChange` is passed (the live feed, not Packet History). Full capture damaged frames (`rx_bad_frame` WS event) go to `stores/damagedFrameStore.ts`, never the raw packet store the map, visualizer, signal audio and stats read; `RawPacketFeedView` merges them in only while `usePacketFilters.showDamaged` (localStorage `remoteterm-packet-feed-show-damaged`, default off) is on (`utils/damagedFrames.withDamagedFrames`). Rows carry `damaged_status`; the inspector shows them as "Damaged frame (...)" with one "Frame Bytes" field and never decodes them, and type and hop filters do not apply to them. `packet.policy` is stored with the packet, so Packet History rows and the seeded feed carry it too. `usePacketFilters.policyOnly` (session-only) keeps packets with a verdict: the feed filters in the browser, Packet History sends `policy_only=true` (`utils/packetHistoryQuery.ts`); the history search also matches the rule name on the server. `utils/packetCsv.ts` exports `policy_action` and `policy_rule`. Route filter: `usePacketFilters.enabledRoutes` over `ROUTE_FILTER_TYPES` (`utils/rawPacketStats.ts`, the decoder's route names, equal to the stored `raw_packets.route_type` labels); the feed classifies with `Utils.getRouteTypeName`, Packet History sends `route_types` only when some are off.
- Settings: master switch and Hide spam in `SettingsLocalSection` (block `spam-guard`, shown under Protection); `SpamGuardStatusLine` in the host repeater and OpenHop settings.

### Bot lists
- `utils/botLists.ts` is a small store outside React holding the `GET /bot-lists` body: `setBotListsState`, `getBotListsState`, `subscribeBotLists`, `useBotLists()` (re-renders on change), `isBotName(name)`, `botSenderName(msg)` (the sender chat shows: `sender_name`, or for a channel row stored without one, as happens for a name with brackets, the `Sender: ` prefix of its text) and `isBotMessage(msg)` (that shown name, or public key: `sender_key`, or the contact of a DM; never an outgoing message). `App` calls `loadBotLists()` once and `useRealtimeAppState` again on every WebSocket reconnect; `useWebSocket` writes the WS `bot_lists` event into the store. Every changing API call answers with the new state, which callers pass to `setBotListsState`.
- Chat: `MessageList` shows a Bot chip on `isBotMessage` (independent of Spam Guard), and props `hideBots` / `onHideBotsChange` filter listed senders out of the view next to the hop-size, malformed and spam filters; the filter menu has "Hide bots". `MessageRowActions` gets `onAddToBotList` (opens `AddToBotListDialog`, which adds the sender to a local list and switches on a list it creates) and `onNotABot` (adds the name to the exceptions; only offered when the name itself is listed). `useRealtimeAppState` takes `hideBotsRef` and treats a hidden bot message like a muted one. `App` refetches unread totals when the store changes while Hide bots is on.
- UI: `settings/SettingsBotListsSection.tsx` is the Bot lists tab of `SpamGuardView` (Hide bots, lists with their Enabled switch, New list, Import file, Export, Delete, "Never a bot") and `settings/BotListDialog.tsx` (the names on one list; editable for a local list only, and only once its names have loaded, because saving replaces the whole list). The tab works without Spam Guard: while `state.enabled` is false `SpamGuardView` shows only this tab (the sidebar still hides the page). Settings > Protection keeps a "Bot lists" line with an "Open bot lists" button (`onOpenBotLists`, wired in `AppShell`): it calls `requestSpamGuardTab('bot-lists')` (`utils/spamGuardNavigation.ts`, same pattern as `manualNavigation.ts`) and leaves Settings for the `spam-guard` conversation; `SpamGuardView` takes the requested tab on mount and on `SPAM_GUARD_TAB_EVENT`.
- Subscriptions: `settings/SubscribeBotListDialog.tsx` works in two steps, "Show the list" (`api.previewBotListUrl`) and then Subscribe (`api.subscribeBotList` with the address the preview returned); editing the address clears the preview, so only a shown address can be subscribed. A subscription's row shows the host of its address (never the full address, which can carry a token), the last refresh time and a Refresh now button (`api.refreshBotList`). `utils/botListErrors.ts` `botListErrorText(t, raw)` turns a server code (`not_https`, `unsafe_url`, ...) or `invalid_file: <message>` into a translated sentence and leaves any other text as it is; the section uses it for toasts and for a list's `last_error`.
- Forward blocking: `SettingsBotListsSection` has a Block forwards checkbox per list (offered on an enabled list; one that is on can always be switched off) with a status line from `utils/botForwardStatus.ts` (`BotListsState.forward`; the section reloads the state, debounced, on the `spam_guard` and `host_repeater` events, since Spam Guard and the armed state decide it). `settings/BotListReviewDialog.tsx` has two modes: `review` confirms names a refresh added (`BotList.review_count`, `BotListEntry.forward_reviewed`; Confirm, Confirm all, Not a bot) and `enable` shows every name before Block forwards is switched on for a subscription, then calls `api.reviewBotList` and `api.updateBotList` in that order. It only ever confirms names it showed, is keyed by list and mode in the section (so it starts clean), and shows why when its names cannot be loaded. The "N new names to review" button names its list in its `aria-label`. `utils/spamRulesDisplay.ts` `rulesForDisplay` is what "Show rules" prints: a bot list's inline names once, a reference in the rules after. `spamGuard/BotForwardStatusLine.tsx` is the one line on the Spam Guard Settings tab (`SpamGuardState.bot_forward`).
- Errors: `utils/botListErrors.ts` words the codes the server answers (fetch codes, plus `host_not_found`, `already_subscribed`, `too_many_subscriptions`, `too_many_entries`, `over_limit`); the toasts of the settings section's actions, the two list dialogs and "Add to bot list" go through `botListErrorText`. A FastAPI validation error (422, `detail` is a list) is worded as `field: message` by `validationText` in `api.ts` `fetchJson`, for every API call, so no toast shows "[object Object]". Refresh now keeps the ids of running refreshes in state: the button is disabled and reads "Refreshing..." until the answer is in.
- Spam Guard catch-up (slices 2 to 4): `SpamKnownPeopleCard` (top of `SpamExceptionsTab`) reads `GET /spam-guard/known?q=&limit=&offset=` via `api.getSpamGuardKnown` (250 ms debounce, pages of 50, read again whenever the Spam Guard state changes) and runs `allow_sender` (Add to Trusted names; the name then leaves this list) / `deny_sender` (Never trust) / `forget_known`. The Trusted names `ExceptionList` carries the `trust_allow_senders` switch (its `children` slot, saved at once through `guard.save`, warning line `spam-senders-off` while off; the list stays editable). `SpamTrustedContactsCard` (Exceptions tab) shows the automatic list: the `trust_contacts` switch (saved at once through `guard.save`), `state.contact_names`, and `GET /spam-guard/contacts` via `api.getSpamGuardContacts` in a collapsed list with Never trust per name. The Never-trusted names list is an `ExceptionList` on `settings.deny_senders`. `SpamOverviewTab` has a channel picker (only with more than one protected channel, remembered in localStorage `spamGuardChartChannel`, wrapped in try/catch) that loads `GET /spam-guard/metrics?channel=` (`api.getSpamGuardMetrics`) for the three graphs; the number tiles keep `state.metrics`. `state.auto_protect` (null unless Monitor with `auto_protect` on) drives the auto-Protect line with `stay_in_monitor` / `watch_again`. A block with `week_at_most` has no Keep button. Block text needs 12 characters.
- Filter library (profiles): `hooks/useFilterProfiles.ts` loads `GET /filter-profiles?kind=` and loads again when the `version` it is given changes (the settings version of the feature the profiles belong to, so "modified" follows the form); `run(call)` takes the server's answer as the new state and resolves to null or the raw error text. `utils/filterProfileErrors.ts` words the error codes (`filterProfileErrorText`, the same shape as `botListErrors.ts`). `spamGuard/SpamProfilesCard.tsx` sits at the top of the Spam Guard Settings tab: the profile in use (with Save to profile and Revert when modified), the list (Apply, Export, Rename, Delete), Save current as profile and Import file. It works with saved settings only, so Apply, Revert, Save to profile and Save current are disabled while `SpamSettingsTab`'s form is dirty. Every refusal is shown as a toast and reloads the list, since a refusal can mean the list is out of date (a profile deleted in another tab). `spamGuard/SpamProfileApplyDialog.tsx` lists every value that will change (labels from the existing `spam_set_<key>_label`, `spam_choice_<key>_<value>`, `spam_mode_*` and `spam_sensitivity_*` keys) and warns when the mode goes to Protect; the card then sends `confirm_protect: true`. Tests that replace the whole `api` object and render `SpamSettingsTab` need `getFilterProfiles` in their mocks (`spamGuardView.test.tsx`).

### Chart zoom/pan (`lib/chartZoom.ts`, `hooks/useChartZoom.ts`, `components/charts/`)

- Time-series charts support wheel-zoom-to-cursor, drag-pan, and double-click
  reset, ported from `DutchMeshCore-Observers` (`svgchart.js` `barViewClamp` +
  `bindTimeZoom`), generalized to an arbitrary `[min,max]` domain.
- `lib/chartZoom.ts` is the single source of truth for the interaction math
  (`clampWindow` / `zoomAtFraction` / `panByFraction`, pure + unit-tested). The
  "x" unit is unix seconds for time charts and a bucket index for index/bin
  charts; `minSpan` is 30 (seconds) or 2 (buckets).
- Two adapters bind it to our two chart systems, so both feel identical:
  - **Recharts:** `useChartZoom` hook + `ZoomableChart` wrapper. The chart binds
    the returned `domain` onto a numeric `<XAxis domain allowDataOverflow
    type="number">` and hides its tooltip while `isPanning`. `RepeaterTelemetry`-
    `HistoryPane` is the exception: it drives its existing `<Brush>` window
    instead (skips drags that start on `.recharts-brush`).
  - **Custom SVG (`MyNodeView`):** `SvgZoomFrame` owns the wheel/drag/dblclick;
    `ZoomableBinChart` wraps it with per-chart index-window state and hands the
    child the visible slice of `bins`/`samples`. Every My Node chart (including
    the line charts) is wrapped, and each zooms independently.
- Wheel is bound with a native non-passive listener so it can `preventDefault`
  (React `onWheel` is passive). New charts opting in should set
  `isAnimationActive={false}` so zoom/pan re-renders don't animate.
- **Large panel (`components/charts/ChartExpand.tsx`).** Every chart has a "+"
  in its top-right corner that opens it in `ChartPanelDialog` with the same
  controls and a Share button (share card 6). `ZoomableChart` and
  `ZoomableBinChart` carry the "+" themselves and open a second instance that
  starts at the inline zoom (`initialView`) and then zooms on its own; pass
  `title` (and `timeRange` for an index axis, `timeOf` for bins, `legend` for
  a legend drawn outside the chart). Any other chart is wrapped in
  `<ExpandableChart title>`, which renders the same element again in the
  panel: a component that holds its own zoom (the Mesh Health scatter) gets
  a fresh instance that starts at full view; zoom state held above the
  element (the repeater telemetry brush, handlers in `BrushZoomWrap`) is
  shared with the panel. The "+" stops mouse down and double click so it never pans or
  resets, and the panel stops React events bubbling out of its portal.
  Recharts charts import `ResponsiveContainer` from `components/charts/`
  (a drop-in that is taller inside the panel); custom SVG charts scale with
  their `viewBox`. Sparklines have no "+".
- **Hover tooltip on the Mesh Health SVG charts
  (`components/charts/ChartHoverTooltip.tsx`).** Packet types, Requests,
  Spam & bots and the advert RSSI/SNR scatter draw in a fixed `viewBox` that
  is stretched to the column width, so text drawn inside the SVG grows with
  the page. Their hover box is HTML laid over the chart instead (the chart's
  wrapper is `relative`, the box is `pointer-events-none`), positioned by
  fractions of the viewBox (`xFrac`, `yFrac`), at 10 px like the legend
  chips. It sits right of the anchor on the left half and left of it on the
  right half. It is not part of the SVG, so `chartCapture` never copies it
  into a share image.

## WebSocket (`useWebSocket.ts`)

- Auto reconnect (3s) with cleanup guard on unmount.
- Optional second argument `events` (`'chat'`) appends `?events=chat` to the URL; the backend then leaves out `raw_packet` and `host_repeater` for that connection (chat popup).
- Heartbeat ping every 30s.
- After every closed connection it asks `/api/health` (`stores/databaseUpdateStore.ts`). While the server answers `status: "migrating"`, `DatabaseUpdateBanner` (under the top bar and in the chat popup) says that the database is being updated; it goes away when the WebSocket opens.
- Incoming JSON is parsed through `wsEvents.ts`, which validates the top-level envelope and known event type strings, then casts payloads at the handler boundary. It does not schema-validate per-event payload shapes.
- Event handlers: `health`, `message`, `contact`, `contact_resolved`, `channel`, `raw_packet`, `message_acked`, `message_deleted`, `contact_deleted`, `channel_deleted`, `error`, `success`, `pong` (ignored).
- Event handlers: `health`, `message`, `contact`, `contact_resolved`, `channel`, `raw_packet`, `message_acked`, `message_failed`, `message_deleted`, `read_state`, `contact_deleted`, `channel_deleted`, `error`, `success`, `pong` (ignored).
- Event handlers: `health`, `message`, `contact`, `contact_resolved`, `channel`, `raw_packet`, `message_acked`, `new_node`, `contact_deleted`, `channel_deleted`, `error`, `success`, `pong` (ignored).
- `host_repeater` is not routed through a handler prop: `useWebSocket` re-emits it as a window event (`utils/hostRepeaterEvents.ts`), which `hooks/useHostRepeater.ts` subscribes to while Settings > Host repeater is mounted.
- Armed mode (plan 29 Phase 3): `HostRepeaterSettings` shows the arm panel only while `env_enabled`; **Arm live repeating...** is disabled with the blocker list (or while `dirty`), opens an inline confirmation with an "I understand" checkbox, then calls `api.setHostRepeaterMode('armed', true)` (`useHostRepeater.setMode`; a 409 carries `blockers` in `ApiError.detail`). While armed a red banner with **Disarm (kill switch)** (`api.disarmHostRepeater`) replaces it; `disarm_reason` / `rearm_pending` are shown after an automatic disarm. `useHostRepeater` applies the live fields of a WS event over local edits so the armed state is never stale. `StatusBar` shows a **Repeating** badge from `hooks/useHostRepeaterArmed.ts` (initial GET + the WS event). `HostRepeaterStatsPane` renders `stats.tx` (sent, errors, queue, drops).
- For `raw_packet` events, use `observation_id` as event identity; `id` is a storage reference and may repeat.
- `raw_packet` carries `relay_reception` / `last_hop_hex` for flood copies stored for Mesh Health "Relay reception". `MeshRelayReceptionPanel` listens through `subscribeRawPackets` (store listener, no render per packet) and re-fetches on short (30m/1h) windows at most every 3 s, with a 30 s poll as fallback.

## Page registry (`navigation/pageRegistry.ts`)

Every full-page view (everything that is not a chat) is declared once in `PAGE_LIST`: type, menu key (`navKey`, the `SidebarToolKey` stored in `sidebar_tool_order` / `sidebar_hidden`), menu id (`defaultId`), primary hash, `aliases` (older exact hashes, mapped to the id they open), `subRoutes` (hashes with a parameter, such as `snmp/<key>` or `map/focus/<key>`), `toHash`, `titleKey` (the one name of the page), icon, group, feature `gate` (`spamGuard`, `wardrive`), `activeOnAnyId` (menu row stays current on sub-pages), `restoreOnReload` ("Reopen last conversation"), buddy `tipKey` and `helpSection`, and the lazy `component`. Readers:

- `utils/urlHash.ts`: `parseHashConversation` and `getConversationHash` go through `parsePageHash` / `pageHash` for every page; only chats, settings and `#add-contact` keep their own code.
- `useConversationRouter`: names a page conversation with `pageConversation(type, t, id)` and restores only pages with `restoreOnReload`.
- `Sidebar`: `NAV_ENTRIES` (pages plus the Channel Finder toggle, `CHANNEL_FINDER_ENTRY`) gives each tool row; `groupToolKeys` splits the user's tool order into `NAV_GROUPS` (Chat tools, Map, Monitor, Packet tools, Network and assets, Protection, Library). Each group heading folds on its own (localStorage `rtfm-sidebar-tool-group-collapse-state`); the rail shows one icon per group (`NAV_GROUP_ICONS`) or every tool icon with a rule between groups (see the rail section). Customize shows one reorder list per group and writes back with `replaceGroupOrder`, so `sidebar_tool_order` stays one flat list. The group order is user-set too: `GroupDragList` gives each group heading in Customize a drag handle and up/down buttons, and the order is stored in the same `sidebar_tool_order` as `group:<id>` markers in front of the tool keys (`serializeToolOrder` / `resolveToolGroupOrder` in `utils/sidebarLayout.ts`, written only when it differs from `NAV_GROUPS`; `resolveToolOrder` ignores them). No markers means `NAV_GROUPS` order, so orders saved before group moving render unchanged. `replaceShownGroupOrder` keeps a group without available tools (Protection with Spam Guard off) in its slot. `groupToolKeys(keys, groupOrder)` takes the order for the sidebar, the rail and Customize; "Reset to defaults" clears both orders.
- `CommandPalette`: the same entries under the same group headings and names, in the user's group order (`sidebarToolOrder` prop).
- `ConversationPane` takes the lazy views from `PAGE_VIEWS`; `AtlasTabBar` takes the Map and My Node names from `PAGES`; `buddyLogic` builds `PAGE_TIP_KEYS` / `PAGE_HELP_SECTIONS` from the entries.

Tabbed pages keep the open tab in the conversation id, so it is in the hash and survives a reload: the view takes `tab={activeConversation.id}` and `onTab` selects `{ type, id: tab }` (ConversationPane), `toHash` writes `#<page>/<tab>`, `activeOnAnyId` keeps the menu row current, and the tab ids live in `navigation/pageTabs.ts` so the registry can accept them without importing the view. Wardrive, Packets (`raw`: `feed` / `history` / `analyze`, hash `#packets`) and Mesh Health (`#mesh-health/<tab>`; bare `#mesh-health` = the tab used last, from localStorage) work this way. To merge a page into another as a tab: drop its `PAGE_LIST` entry and its `ConversationType`, add its old hash to the target's `aliases` (hash to tab id), and add its menu key to `MERGED_TOOLS` in `utils/sidebarLayout.ts` (a stored order puts the target in its place; a hidden old key is dropped, never carried to the target). Merged so far: Mesh Trends into Mesh Health (`trends`), Packet Feed / Packet History / Analyze Packet into Packets. Route watch stays a Mesh Health tab because its Web Push opens `#mesh-health` (backend `route_watch.py`); the Watches page links to it.

Adding a page: add its type to `ConversationType` (`types.ts`), add one `PAGE_LIST` entry (the default menu order is the list order, grouped), give `titleKey` (and a group key if new) EN/NL/DE strings, and add its render branch in `ConversationPane` (props differ per view, so that part is not generic). Hashes, sidebar row, rail icon, Customize entry, palette entry, buddy tip and help link follow. `test/pageRegistry.test.ts` checks old hashes, duplicate ids/routes and the three catalogs.

## URL Hash Navigation (`utils/urlHash.ts`)

A hash that names no route (`isUnknownHash`) shows a "Page not found" toast once and then falls back like an empty hash. Channel and contact hashes are not "unknown": they are resolved, or reported as not found, after their data loads. A new page route goes in the page registry (above); a new settings section in `SETTINGS_SECTION_ORDER` (an old key in `LEGACY_SETTINGS_SECTION_ALIASES`). Anything else is reported as unknown. `#main-content` (the skip link) is ignored.

Supported routes:
- `#raw`
- `#map`
- `#map/focus/{pubkey_or_prefix}`
- `#visualizer`
- `#search`
- `#trace`
- `#settings/{section}`
- `#channel/{channelKey}`
- `#channel/{channelKey}/{label}`
- `#contact/{publicKey}`
- `#contact/{publicKey}/{label}`
- `#link/{pubkeyA}/{pubkeyB}` - link detail page (`LinkDetailView`); conversation type `link` with id `a~b`
- `#manual` - User Guide (`ManualView`); conversation type `manual`
- `#knowledge-base` - Knowledge base (`KnowledgeBaseView`); conversation type `knowledge-base`
- `#meshdeck` - MeshDeck (`components/meshdeck/MeshDeckView`); conversation type `meshdeck`
- `#dashboards` - Dashboards list (`components/dashboards/DashboardsListView`); `#dashboard/<id>` - one dashboard (`DashboardView`). Conversation type `dashboard`, id `dashboards` for the list, else the dashboard id (URL-encoded in the hash)
- `#add-contact?pubkey={64 hex}&name={text}` - not a conversation: `useAddContactHashRoute` (in `hooks/useNewMessageDialog.ts`) opens `NewMessageModal` on the New contact tab pre-filled (`prefillRequest` `tab: 'new-contact'`, `fromLink: true`) and clears the hash with `replaceState`, so a reload does not reopen it. It only pre-fills; the contact is added on the user's **Create** click, never by the route. `parseHashAddContact` / `parseAddContactQuery` require a 64-hex key (lowercased) and keep `name` as plain text (control characters dropped, capped at `ADD_CONTACT_NAME_MAX` = 32 characters). An invalid link shows a toast and opens nothing. `useConversationRouter`'s popstate handler ignores this hash so the open conversation stays.
- `#channel-registry` never carries an edit target: the channel header / info panel shortcut navigates with `Conversation.registryEditKey`, which `ChannelRegistryView` (`editChannelKey`) uses once to open that channel's edit modal (seeding the entry if missing)

Where `{section}` is one of `radio`, `local`, `radio-app`, `database`, `fanout`, `openhop`, `handy-info`, or `about`.

Legacy name-based channel/contact hashes are still accepted for compatibility.

## Conversation State Keys (`utils/conversationState.ts`)

`getStateKey(type, id)` produces:
- channels: `channel-{channelKey}`
- contacts: `contact-{publicKey}`

Use full contact public key here (not 12-char prefix).

`conversationState.ts` keeps an in-memory cache and localStorage helpers used for migration/compatibility.
Canonical persistence for unread and sort metadata is server-side (`app_settings` + read-state endpoints).

## Utilities

### `utils/pubkey.ts`

Exports:
- `getContactDisplayName(name, pubkey, lastAdvert?, nickname?)`: the local nickname when set, else `name`, else `[unknown sender]` (full key never advertised) or a 12-char prefix. Call sites pass `contact.nickname`.
- `contactMatchesQuery(contact, query)`: search on nickname, advertised name or key prefix (Sidebar, Node Map search).

**Local nickname (`contact.nickname`, migration `_189`) is display only.** The sidebar, chat header (`ChatHeader` `headerTitle` reads the live contact, so a rename shows in an open chat) and conversation names, the DM sender in chat, Contact info, Node Map labels and popups, Message Search, the command palette and Web Push DM titles show it. Anything sent over the air keeps the advertised `name`: a click on a sender mentions `mentionSender` (`MessageList`), a DM reply mentions the contact's `name` (`useConversationActions` `dmMentionName`, through `contactsRef`; the conversation name may be the nickname), and contact shares, reactions and fanout use `name`. Matching received text to a contact (`getContactByName`, channel senders) also stays on `name`. Not converted: fleet, packet graph, power-outage and filter-stats tables still show `name`.

### `utils/pathUtils.ts`

Distance/validation helpers used by path + map UI.

`resolvePath` turns a message path into sender, hops and receiver for
`PathModal`, `PathRouteMap` and the route share card. Each hop's prefix matches
(repeaters only) go through `pruneImpossibleHopMatches` first: a match farther
than `links x MAX_SINGLE_HOP_KM` (250 km) from the nearest located anchor on
either side (sender, own radio, or a hop resolved to one located match) is
moved to `PathHop.ignored`. Only hops with several matches are pruned, matches
without a location are always kept, and a hop that would lose every match
keeps them all. `PathModal` shows a note under a hop with ignored matches. The
packet feed's hop names (`pathHopNames.ts`) and the map's packet reveal
(`resolvePacketContacts`) only use unique matches and are not pruned; the map
link layer has its own opt-in cap (`max_km`, `app/services/advert_links.py`).

### `utils/traceMapUtils.ts`

Pure helpers for `TraceRouteMap.tsx`: `resolveTraceNodeLocations` places each
trace node ('local' at the radio config's location, 'repeater' at its matching
contact's effective location via `getEffectiveLocation`, 'custom' hex hops
never located), `buildTraceMapSegments` turns the located nodes into line
segments and marks a segment `dashed` when it bridges one or more skipped
(unlocated) hops. No component or maplibre dependency, so these are unit
tested directly (`test/traceMapUtils.test.ts`).

### Time-range selection (`components/TimeRangeSelector.tsx`, `utils/timeRanges.ts`, `utils/timeRangePreference.ts`)

Shared, single-source-of-truth time selector used by My Node, Mesh Health, Map,
and the Raw Packet Feed. `utils/timeRanges.ts` defines the base ranges
(`20m 1h 3h 6h 12h 24h 48h 3d 7d 14d 30d`) + `resolveRange(id, {nowSec, custom…,
extras})`. `TimeRangeSelector` renders the base buttons plus per-page extras
(`extrasBefore`/`extrasAfter`/`extrasSpecial`) and the Custom From/To/Apply row;
it owns only the option list and selection, not live-vs-DB or auto-refresh (those
stay per page, keyed off the selected id). `utils/timeRangePreference.ts`
persists each page's selection to localStorage (`rtfm-mynode-window`,
`rtfm-meshhealth-window`, `rtfm-rawfeed-window`; Map uses `remoteterm-map-since`
[+ `-custom`]). The Raw Packet Feed's base windows are DB-backed via
`api.getRawFeedStats` (mapped into a snapshot by `buildSnapshotFromHistorical`);
its `1m/5m/10m`/`session` windows stay in-memory (`isRawFeedLiveWindow`).

## Types and Contracts (`types.ts`)

`AppSettings` currently includes:
- `max_radio_contacts`
- `auto_decrypt_dm_on_advert`
- `advert_new_contacts_per_hour`, `contact_cleanup_enabled` (Settings > Data and storage, block `db-new-contacts`)
- `last_message_times`
- `advert_interval`
- `last_advert_time`
- `flood_scope`
- `known_regions`
- `blocked_keys`, `blocked_names`, `discovery_blocked_types`
- `discovery_require_location_types` (optional in the type; Settings > Radio & App "Skip New Nodes Without a Location")
- `tracked_telemetry_repeaters`, `tracked_telemetry_contacts`
- `auto_resend_channel`
- `send_gap_seconds` (Settings > Radio, "Spacing between sends"; 0-30, committed on blur or Enter)
- `telemetry_interval_hours`
- `telemetry_schedule_minute` (`-1` automatic, `0`-`59` fixed; the effective minute is in `TelemetrySchedule.schedule_minute`)

Note: MQTT, bot (since removed), and community MQTT settings were migrated to the `fanout_configs` table (managed via `/api/fanout`). They are no longer part of `AppSettings`.

`HealthStatus` includes `fanout_statuses: Record<string, FanoutStatusEntry>` mapping config IDs to `{name, type, status}`.

`FanoutConfig` represents a single fanout integration: `{id, type, name, enabled, config, scope, sort_order, created_at}`.

`RawPacket.decrypted_info` includes `channel_key` and `contact_key` for MQTT topic routing.

`UnreadCounts` includes `counts`, `mentions`, `last_message_times`, `last_read_ats`, and `first_unread_ids`.

The unread divider is anchored to `first_unread_ids` - the id of the oldest unread message per conversation - not to a timestamp. `MessageList` locates it with `findIndex(msg.id === unreadMarkerMessageId)`, which returns `-1` when that message is not in the loaded window; that is the signal to offer "Jump to unread" (routed through the `targetMessageId`/`getMessagesAround` path) rather than render a divider. Locating by timestamp instead would return index 0 whenever the boundary sits further back than the loaded window, silently placing the divider on the wrong message.

Counts are incremented live over WebSocket while `first_unread_ids` only arrives with a full `/read-state/unreads` fetch, so `useUnreadCounts.incrementUnread` seeds the boundary itself on the read→unread transition. A channel going unread while the app is open would otherwise have a count but no boundary, and no divider at all.

**Read in another browser** (upstream #368): the server broadcasts `read_state` after every mark-read, mark-unread and mark-all-read; `useRealtimeAppState.onReadState` hands it to `useUnreadCounts.applyRemoteReadState`. It only sets state and never posts, so browsers cannot set each other off, and it is idempotent because the browser that made the change gets its own event back. `has_unread: false` drops that conversation's count, mention and `first_unread_ids` entry and stores its `last_read_at`, with no request. `has_unread: true` (a boundary read that left newer messages, or mark-unread) fetches `/unreads` through `loadUnreads` (not `fetchUnreads`, which would mark the open conversation read and broadcast again), debounced `REMOTE_READ_REFETCH_DEBOUNCE_MS` (500 ms) so a burst shares one fetch. `type: 'all'` clears every count and mention. The conversation open in this browser is never touched (for `all`, its `first_unread_ids` and `last_read_ats` entries are kept), so its unread divider and "summarize after" point stay where they were.

**Mark unread from here**: a message-row action (`MessageRowActions`, envelope icon, incoming messages only) calls `useUnreadCounts.markConversationUnreadFromMessage`, which hits `api.markContactUnread`/`api.markChannelUnread` (`POST .../mark-unread {message_id}`) and then resyncs via `refreshUnreads`. Decision: read state stays server-side and shared across browsers, consistent with mark-read. Because the app auto-re-marks the active conversation as read on every `/unreads` refresh (WS reconnect, mute toggle, `channelsLen`/`contactsLen` change - see `fetchUnreads`), marking the *currently open* conversation unread would otherwise be wiped out on the very next such refresh. `useUnreadCounts` suppresses that auto re-mark for the conversation just marked unread (`suppressAutoReadKeyRef`) until the user genuinely navigates away and back to it (`prevActiveKeyRef` distinguishes a real navigation from an incidental re-render with a new `activeConversation` object for the same conversation) - at that point it is treated as read again, like any other conversation. There is no sidebar-level "mark unread" (no context-menu pattern exists on the sidebar rows to hang it off); only the per-message row action exists.

## Contact Info Pane

`ContactInfoBody`'s Network region also lists **Positions** (`ContactPositionsSection`, plan 14): the advertised positions from `GET /api/contacts/{key}/location-history` (`api.contactLocationHistory`, rounded to 4 decimals server-side), newest first, formatted with the coordinate-format preference and first/last seen; hidden until at least one is stored (`data-testid="contact-positions"`).

**Wardrive page screen** (`src/wardrive/screen/`): `WardriveApp` keeps the state and logic and renders `WardriveScreen` (regions: map, top (with `topbar`), log, rail, hud; safe-area padding; only the cards take touches so the map stays draggable; it measures the top bar and the HUD and reports `onInsets({top, bottom})`, which `LiveMap` gets as `insets` for `lookAheadPadding`, and sets `--wd-top-h`, `--wd-hud-h`, `--wd-bottom-h`). The live log is its own region under the top stack, wrapped in `MovablePanel` (drag by the handle, spot in `rtfm-wardrive-log-pos`, kept on screen by its width, double-tap the handle for home); it scrolls inside. `useFullscreen` drives the top bar's Full screen button (`document.documentElement.requestFullscreen`, hidden where unsupported). `LiveMap` folds the compact map credits on ready and on the first idle. Parts: `TopBar` + `StatusDots` (`radioDot`, `brokerDot`, `uploadDot`), `Banners` (one-time screen hint under `rtfm-wardrive-hint-screen`), `ReceptionLog` (sizes full/three/one/hidden in `rtfm-wardrive-log-size`), `Hud` (`formatAge`; backlog badge from 25, alarm from 250), `RightRail` (phase 3: View, Compass, Sound, Node positions; each label names its state), `StartScreen` (`startScreenWanted`, dismissed in `sessionStorage`), `MenuSheet` (Status/Settings/Drives/Reports/About; the earlier panels plus `UploadPanel`; Drives holds `reports/DrivesPanel` and the button that opens `coverage/CoverageScreen` (the coverage map full screen over the drive screen, `driverCoverageApi`), Reports is `components/ReportsTab`), `AboutPanel`. Logic modules: `signal.ts` (`rssiTier`: the RX app's six bands, `tierColor` with a CVD ramp; the coverage map's features use it), `speed.ts` (`SpeedTracker`, `formatSpeed`; `Fix` carries optional `speedMps`/`headingDeg` from `coords` or NMEA RMC), `liveLog.ts` + `useLiveReceptions.ts` (the reception store: this page load's receptions, heard whenever a radio is connected, up to `STORE_MAX` 5000, plus up to 5000 rows this browser stored in the queue in the last 7 days for the account's radios (`Queue.obsBefore`, `stored: true`, loaded again when the channel keys change); every reception decoded (`decode/reception.ts`) in arrival order through one promise chain; `kept` only while driving with a usable fix; renders batched every 100 ms), `trail.ts` (a point every 5 m), `useWardriveSound.ts` (the app's `signalAudioEngine`, started from the Sound button), `map/liveLayers.ts` + `map/LiveMap.tsx` (`MapSurface` with `fabs={}`, layers `wd-trail`, `wd-live-points`, `wd-live-selected`, `wd-me` and the phase 3 layers below; lazy-loaded; mocked in page tests since MapLibre does not run in jsdom). Layout: `WardriveScreen` measures the HUD (`--wd-hud-h`, the map's bottom controls sit on it) and the whole bottom block with the rail (`--wd-bottom-h`, the top stack stays clear of it); `screen/screen.css` keeps the attribution left of the rail and lays the rail in a row on short screens (max-height 480 px). `MapErrorBoundary` keeps the screen up when the map chunk fails (retry builds a fresh lazy). `map/liveLayers.ts` `followView` (follow zooms in from region zoom; the pitch belongs to the view mode and the bearing to the compass mode). The HUD says why Start is not possible (`startHint`); sound saved as on starts with the first tap on the page. Theme: `theme.ts` `bootWardriveTheme()` (same boot as `src/main.tsx`, follows a theme change in another tab); `main.tsx` imports `app-layers.css` and `accessibility.css`; `bundling/fonts.ts` `wardriveFonts(fontsDir)` copies `public/fonts` to `dist/wardrive/fonts/` and points the CSS at `../fonts/` (the service worker caches `fonts/` like `assets/`).

**Wardrive page** (`frontend/wardrive.html`, `vite.wardrive.config.ts`, code in `src/wardrive/`): a second Vite build to `dist/wardrive/` (`npm run build` runs both; `packaged-build` writes `prebuilt/wardrive/`) with `base: './'` and its own `wardrive-public/` (the service worker), because every file it loads must live under `/wardrive/`, outside the main Basic login. It uses the app's catalogs (keys `wardrive_page_*`) and theme, but not `I18nProvider`: `src/i18n/context.ts` holds the context and `useT`/`useLocale` (English default) so code can use them without importing every catalog, `src/wardrive/pageI18n.tsx` (`WardrivePageI18n`) loads Dutch or German on demand from the saved `locale`, and the `wardriveI18nOnly` plugin in `vite.wardrive.config.ts` swaps `src/i18n/index.ts`'s `./I18nProvider` import for `src/wardrive/i18nProviderStub.tsx` so the other catalogs become separate chunks. The page imports `@michaelhart/meshcore-decoder` only in `decode/` (phase 2: the wardrive chunk went from 633 kB / 195 kB gzip to 802 kB / 247 kB); `forward/payloads.ts` keeps its own payload type names, checked against the decoder in tests. Decoding (phase 2): `decode/channels.ts` (`PUBLIC_CHANNEL`, `deriveChannelSecret` = first 16 bytes of SHA-256 of `#name`, `buildChannelKeys`, `publicChannelKeys`, `normalizeHashtag`), `decode/reception.ts` (`decodeReception` never throws: an unreadable frame is `Unknown`; adverts are checked with `decodeWithVerification`, a bad signature keeps type and hops and drops the sender; rx's sender rules: TRACE none, flood hops > 0 the last path entry (`relay` from 2 bytes, `path_hash` at 1), zero hops advert key / channel sender / discover key / source hash; a GroupText gets a channel and text only when decrypted, and when several known channels share its 1-byte hash (`ChannelKeys.byHash`) the one whose key decrypts it (`ChannelCrypto`) names it). `@noble/ed25519` fails jsdom's cross-realm byte check, so `reception.test.ts` runs in the node environment. Names: `names.ts` (`NodeDirectory` indexes 2/4/6-hex prefixes and keys, newer `seen` wins the name, a position or role only the other copy knows is kept, `version` per instance; `reachKm` free-space at 868 MHz with a 36 dB budget, capped 15 km; `attribute` places a relay/hash on the one positioned node in reach, `prefixKnown` counts positioned nodes only (rx's rule); `nameParts` (consensus for prefixes, `~` for a guess), `shownId`, `senderLine`), `nodeSources.ts` (`boxAround` +-1.0/+-1.6 deg, `needsNewBox` outside the middle half, IndexedDB `rtfm-wardrive-nodes`, driver channels in `rtfm-wardrive-driver-channels`), `useNodeDirectory.ts` (cache at mount, `/config` on login, `/nodes` on the first usable fix and again after leaving the box and 10 minutes, the radio's contacts once per connection via `Companion.contacts()` = `CMD_GET_CONTACTS` 0x04, run in the same one-at-a-time chain as signing). Filters: `filters.ts` (`PACKET_TYPES` 14, `idClass`, `TIME_WINDOWS`, `Filter`/`DEFAULT_FILTER` (30 min), `activeFilterCount`, `Stand` + `standFilter`, `makeFilter`; persisted in `rtfm-wardrive-filter`, `-stand`, `-ignore`), `targets.ts` (`TARGET_KINDS`, `senderRows`, `senderList`, `topSenders`), `useReceptionView.ts` (one view for map, log and HUD: attribution and names memoised per entry and directory version, filter per tick, `ViewEntry` objects kept while unchanged, and `shown`/`all` keep their identity while every element is the same, so the log's memoised rows and the map's `setData` skip unchanged ticks; `WardriveApp.selectEntry` is one stable callback for the same reason), `arrow.ts` (bearing, heading source compass below 1 m/s and course from 2 m/s, `estimateFor`, `arrowTarget`, `arrowFor`), `compass.ts` (`requestCompassPermission` on Start driving, `watchCompass`; updates throttled to 200 ms in `WardriveApp`). Screen: `TopBar` target chip and Filters pill, `TargetSheet`, `FilterSheet`, `Hud` arrow + sender line + tools (Targets, Add, Ignore, All; below 380 px Add, Ignore and Float are icon only so the row does not wrap), `ReceptionLog` rows memoised (`LogRow`, age string from the parent), the full log renders at most `LOG_RENDER_MAX` (200) rows, Space does not scroll, Back to live; `TargetSheet` pages six senders at a time (scroll or Show more); `useNodeDirectory` rebuilds channel keys only when the names change (each new keys object re-decodes the stored history) and uses the first `cache` it is given; `map/liveLayers.ts` `selectionPan` (re-selecting after a clear pans again); `LiveMap` draws the view's shown set. Pure modules carry the logic and are unit tested: `packet.ts` (frame walk, firmware packet hash), `messages.ts` (obs/track, byte for byte core-hunter's `wardrive.js`; vectors in `src/test/wardrive/vectors.ts` came from running that file), `radio/protocol.ts` + `radio/serialFraming.ts` + `radio/companion.ts` (APP_START/SELF_INFO, RX log 0x88, sign 33/34/35; USB framing 0x3c/0x3e + uint16 LE), `position/nmea.ts`, `capture.ts` (usable fix: at most 100 m and 10 s; `TrackWindow` every 10 s / 25 m), `queue.ts` (IndexedDB, one watermark per destination, `radios(kind)` lists radios with rows, `prune(..., dropWhenOld)` also drops old rows of radios it is told to, `fake-indexeddb` in tests), `uploader.ts` (one destination per radio, `localDest(key)` = `rtfm@<KEY>`; only radios on the logged-in account (`accountRadios`, from `me`) are uploaded, rows of another account's radio wait (`otherAccounts` in the status) and go after `KEEP_DAYS` when an account is logged in; logged out it sends nothing and reports `logged-out` while rows wait; a 403 keeps the rows and calls `refreshAccount` (the page reloads `me`, so a removed radio's rows wait like another account's); 401 pauses, network/5xx/404/408/429 retry, other 4xx set aside), `account.ts`, and forwarding in `forward/` (`brokers.ts` the served `Broker` shape, `parseBrokers` (drops entries the page cannot use, and the id `rtfm`: `RESERVED_BROKER_IDS`, since the upload is destination `rtfm@<KEY>`) and `DEFAULT_BROKERS`, the two DMC collectors used before the server answered; `brokerConfig.ts` the last served list in `rtfm-wardrive-served-brokers`; `token.ts` the radio-signed token for the broker's `audience`, checked in tests with `verifyAuthToken` from `@michaelhart/meshcore-decoder`, the library the collector uses; `payloads.ts` wardrive topics, `observerTopic` (`meshcore/<REGION upper>/<KEY>/packets`) and `observerPacket` (app/fanout/community_mqtt.py `_format_raw_packet`, key for key; time fields from `rx_at`, route letter from the raw header); `settings.ts` switches and tokens in `localStorage` (an older page's on8ar account is dropped on load); `forwarder.ts` one radio to one broker, destination `<broker>@<KEY>` with its own watermark, ack after PUBACK, a packets broker marks tracks done, `stop()` also ends a connection that comes up after it; `client.ts` the `mqtt` package behind `MqttLike`), wired by `useForwarding.ts` (takes the served list: one forwarder per served broker switched on, rebuilt when its served entry changes, stopped when it is no longer served; `keepOnly(ids)`, called with each served list, drops the switches of brokers no longer served; `forgetCredentials` clears the tokens on log out, and `WardriveApp.dropAccountBrokers` removes password brokers from state and cache on log out or when `/me` says logged out). `useNodeDirectory` asks `/config` on login and every `CONFIG_REFRESH_MS` (10 minutes). Phase 4 (radio and signal): `radio/companion.ts` `stats(0|1)` (`CMD_GET_STATS` 0x38, `RESP_STATS` 24, `protocol.ts` `parseStatsCore` battery mV at [2-3], `parseStatsRadio` noise floor int16 at [2-3]; after a timeout no stats are asked for 5 minutes, so signing is not held up), `useRadioStats.ts` (battery every 60 s, noise every 10 s or 50 m, at most 5000 noise readings in memory), `radio/battery.ts` (`batteryKnown`: under 1000 mV is no measurement, MeshCore boards without sensing report 0; 3000-4200 mV linear, low below 3500, above 5000 mV volts only; readings reset when the companion changes), `signal.ts` `plotOffset(calibration, attenuator)` (colours, hexes, pillars; numbers stay measured), `components/AttenuatorSetting.tsx` (`rtfm-wardrive-attenuator`), `components/NoiseMapSetting.tsx` (`rtfm-wardrive-noise-map`) and `map/noiseLayer.ts` (`wd-noise` rings under the points), `float/floatModel.ts` (`floatModel`, `floatSupport`: pip wherever the browser has picture-in-picture, Android included; else fullscreen on Android; else no Float tool) and `float/FloatReadout.ts` (960x540 canvas, or upright when its `portrait` option says so: `relayout()` resizes it on an orientation change, no orientation lock; `captureStream(0)` + `requestFrame` per draw, off-screen canvas and video in `WardriveApp`). Settings > Wardrive: `WardriveBrokersCard.tsx` and `WardriveCalibrationCard.tsx` next to `WardriveChannelsCard.tsx`, all on `api.getWardriveConfig` / partial `api.putWardriveConfig`. Phase 5 (Auto-discover, the page's only transmitter) in `discover/`: `frames.ts` (Discover 0x37 0x81 0xff + tag, trace 0x24 tag/auth LE + flags 0 + path, self advert 7 0, telemetry 39 (key at byte 4), anonymous 57 key type 0; SENT 6, pushes 0x8B and 0x8C), `airtime.ts` (RadioLib time on air, preamble 32/16, 62.5 kHz, CR 4/5, `minPeriodMs` = airtime / 0.10), `gate.ts` (10 s / 50 m, floor, pending pings, 1.5 s stagger), `sweep.ts` (batch 4, backoff 0/30 s/2 min/10 min), `asks.ts` (tag and 1-byte-hash matching, refused when ambiguous, 30 s), `targets.ts` (rx's repeater reading: newest per sender, Repeater role or relay or trace_reply, collapsed on the first byte), `contactPath.ts` (zero-hop override with restore records `rtfm-wardrive-contact-restore:<self>:<target>`, one exchange at a time), `autoDiscover.ts` (`AutoDiscover`, one per radio connection, 1 s timer) and `useAutoDiscover.ts` (the switch: never stored, off on every connection). Vectors in `src/test/wardrive/discoverVectors.json` came from running core-hunter's own modules (generator in the phase 5 ledger). `Companion.transmit(frame, 'ok' | 'sent')` and `request()` run in the one-at-a-time chain (a frame counts for the floor on OK/SENT or a timeout, not on ERR); `onPush` for the reply pushes. `SELF_INFO` byte 56 gives `sf`. `decodeReception` adds `traceTag` and `heardUsSnr` for a TRACE; `useLiveReceptions` takes the engine's `attribute` (kinds `trace_reply`, `telemetry_reply`, `anon_reply`). The rail's Auto-discover button sits second; `components/IntroduceSetting.tsx` (`rtfm-wardrive-introduce`); `useWardriveSound().tx(kind)` plays the app's own `onTx` tones. Every test uses fakes: nothing in the suite transmits. The stored-data map is the coverage map (`coverage/`, below); the old `map/WardriveMap`, `map/WardriveMapView`, `map/geo.ts`, `map/details.ts` and `components/MapPanel` are gone. Browser adapters (`radio/transport.ts` Web Bluetooth/Web Serial, `position/sources.ts`) are thin and reach `WardriveApp` through its `deps` prop. `wakeLock.ts` holds a screen wake lock while a drive runs (asked again when the page becomes visible). `queue.keepQueue()` asks for persistent storage on Start driving. `useDrive` stops a drive only on unmount (through a ref): a cleanup keyed on `stop` ran when the queue opened and, flushed after a click, ended a drive that had just started. `radio/companion.ts`: after a sign step times out, the next signing's start ignores error frames (the radio answers in order, so a late error of the old step can come first). `wardrive-public/sw.js` caches the page and assets (matches ignore `Vary`: the server varies on Origin and the page's crossorigin requests carry one) and, on each `wardrive-precache` message from the page, stores the page with every file `assets.json` lists (the build writes it, `src/wardrive/bundling/assetList.ts`), all or nothing and skipping files already cached, then drops cached assets not on the list. A failing cache storage never fails a request: reads and writes go through `cached()`/`store()` and fall back to the network; a page load waits `NAV_TIMEOUT_MS` (4 s) for the network, then opens the cached page (a late answer is not stored: the precache stores the new page with its files), and a 5xx answer gives way to the cached page too; the Claude desktop browser pane cannot register service workers, test it in a real Chrome.

**Coverage map** (`src/wardrive/coverage/`, map.mesh-hunter.eu parity, shared by Tools > Wardrive's Map tab and the page's `CoverageScreen`): pure modules `state.ts` (`CoverageState`, `DEFAULT_STATE` (Hex, Last 30 days), `QUICK_RANGES`, `resolveTime` (`now`, `now-<n><m|h|d>`, `now/d` local midnight, or a local date-time), `isLive`, `encodeState`/`decodeState` (non-default keys only; a bad value falls back per key), `queryParams` (the All stand keeps drivers, time and ignore; every known driver picked = no `users`), storage under `storeKey`), `urlState.ts` (`searchUrlState`: the map's keys `MAP_KEYS` live in the query string beside the hash route, removed on unmount; `link` builds a shareable address), `zoomFade.ts` (their zoom fade on our grid: points fade in 13.25 to 18.25 in flat Auto, step at 19 in 3D; `cellSizes(z)` gives the zoom's size and its nearer neighbour, even sizes in slot a; `sizeShare`/`cellOpacityExpr`/`barOpacityExpr` hand over across `hexResForZoom`'s steps, width 0.95 flat / 0.75 3D; bar opacity carries plain numbers since extrusion opacity cannot read feature values), `features.ts` (points, pillars, cells, ring, pin, bounds; signal tiers), `api.ts` (`CoverageApi`: `nodes`, `points`, `cells`, `drivers`; `coverageApi(getter, extra)` adds view-as params to the map calls only; `fetchAllPoints` pages 5000 to 25000), `driverApi.ts` and `components/wardriveAdminCoverageApi.ts` (`adminCoverageApi({asUser, asGroup})`), `locate.ts` (their Locate maths: 10 m dedupe, median outlier rejection with a 20 km floor, linear-power RSSI weights capped at -55 dBm, path-loss fit on a 16 x 16 grid refined five times with the weighted centroid as fallback, 64 x 64 density heatmap padded by 3 sigma, geometry stats; `estimateFor` for node estimates; pinned by `src/test/wardrive/coverage/locateVectors.json` from running their `web/locate.js`), `attribution.ts` (reach attribution: `reachKm` 36 dB at 868 MHz capped 15 km, `registryIndex`, `attributeReception` node/collision/estimate, `registryMatcher`, `padBounds`), `reach.ts` (`hueSlot` FNV-1a to 12 slots, `assignHues` 2 km rule, `rayStyle`, `coverageStars`, `coverageFeatures`, dim 0.25), `nodePositions.ts` (`driftPresentation` tight 100 m / search circle at encirclement 0.5 / unverified, `groupForNodes`, `nodeRows`, `nodeLayerFeatures`); attribution, reach and node rows are pinned by `reachVectors.json` from their `attribution.js`/`coverage.js`/`nodelayer.js`. `overlays.ts` builds the node, reach and Locate layers (`buildNodeOverlays`, `starsFor`, `buildLocateLayer`), `heat.ts` the heat image (their ramp, floor 0.12, alpha to 210), `heardCard.ts` the Repeaters heard share card (stars in view, left off over 30 km, routes per driver at 5 min / 3 km, our res-8 cells; `renderHeardCard` on `share/renderCard`, PNG only). `CoverageMapGL.tsx` is the MapLibre glue on `MapSurface` (sources `cov-hex-a`/`-b` (+ `-3d`), `cov-points`, `cov-pillars`, `cov-selected`, `cov-pin`, `cov-live`, `cov-node-*`, `cov-reach`, `cov-locate-*`, image source `cov-heat` under our layers; Locate's `overlays.locate` hides every other layer; re-added on `onBasemapReapply`; `ref` handle zoomIn/zoomOut/north). `CoverageMap.tsx` owns state, loading (debounced, the newest request wins, abort on change; points only where `pointShare > 0`, cells for `cellSizes` where `hexShare > 0`; nothing while Locate is on; live tick 10 s), the bar (`DriverPicker`, `TargetPicker` (loads its candidates when opened, without the sender filters), `TimeRange`, `FilterPanel`, Receptions, Export, Map settings `Dropdown`, `extraBar`), the rail (zoom, compass, 2D/3D, node positions stops), the readout (`role=status`), the cards (`ReceptionCard` with `details.ts` `pointDetails`, Locate this sender and Ignore this ID; `CellCard`; `NodeCard` with Show/Hide reach), `ReceptionList` (newest 200 of the range, 5 s poll while live, `receptionKey`, `pointInRing` for a tapped cell), `LocateBox`, `IntroCard` (once per `storeKey`) and the node layer (registry box over 4 x 6 degrees after the 15 km pad = notice, no request; window points without the sender narrowing cached 9 s). Props: `api`, `urlState`, `storeKey`, `live`, `focus`, `banner`, `extraBar`, `extraParams` (the owner's group and radio), `exaggeration`, `brand`, `showIntro`, `debounceMs`, `now`. Tests mock `CoverageMapGL` (`coverageMap.test.tsx`) or `MapSurface` (`coverageMapGlue.test.tsx`).

**Drivers tab** (`components/WardriveDriversPanel.tsx`, Tools > Wardrive `#wardrive/drivers`): the users, radios and groups UI that was in Settings > Wardrive, plus last login (`WardriveUser.last_login_at`), Set password (`api.setWardrivePassword`, at least 10 characters), the audit log (`api.getWardriveAudit`, `wardrive_audit_<action>` labels) and View the map as a user or group (`onViewAs`). `WardrivePage` keeps `viewAs` across tab switches and passes it to `WardriveMapPage` (View as select, banner, Back to everything).

**Wardrive section** (`components/settings/SettingsWardriveSection.tsx`, Settings section `wardrive`): listed in the settings nav, the command palette and `SettingsModal` only when `health.wardrive_enabled` is true (same gating pattern as `openhop`). Self-contained: it loads through `api.getWardriveAdminStatus` / `getWardriveUsers` / `getWardriveGroups` (`/api/wardrive-admin/...`) and reloads after every change. `WardriveChannelsCard` (its own load, `api.getWardriveConfig` / `putWardriveConfig`, type `WardriveAdminConfig`): the hashtag channels drivers decode, the owner's list or the radio default (PUT `null` goes back to it); a refused name shows the server's 422 message. Shows the `unprotected` warning (`role="alert"`) when the main Basic login is off, and the page address (`window.location.origin` + `page_path`); users (visibility select, Disabled checkbox, Delete with confirm, radios with Remove and confirm, one checkbox per group for membership) and groups (rename on blur, member count, Delete with confirm, New group) moved to the Drivers tab (`WardriveDriversPanel`). The coverage map and the drivers are not here: they are the Map and Drivers tabs of Tools > Wardrive (`WardriveMapPage` and `WardriveDriversPanel` inside `WardrivePage`; offered only when `wardriveEnabled` = `health.wardrive_enabled`, like `spam-guard` with `spamGuardEnabled`); Settings > Wardrive keeps the status, page address, channels, brokers and calibration, and points to them. **Map functions** (phase 3, pure modules in `src/wardrive/map/`, unit tested; `LiveMap` is the MapLibre glue, mocked in page tests): `viewModes.ts` (rx's five `VIEW_STATES`, `layerVisibility` (flat hexes under pillars in 3D), `pitchTransition` only when crossing 2D/3D; stored in `rtfm-wardrive-view`), `compassMode.ts` (static / north / heading, `bearingFor`, `lookAheadPadding` a third on top; `rtfm-wardrive-compass`), `hexLayer.ts` (cells at `hexResForZoom`, colour of the best tier, `heightFor` (rssi + 130) x 4 m, labels from zoom 16, res-14 pillars), `rides.ts` (gap over 10 minutes, backlog outlines from zoom 12), `nodeLayer.ts` (`nodesInView` with a 15 km margin for reach, `receptionsByNode` refuses ids that fit two nodes, `nodeFeatures`: advertised, estimate (`arrow.estimateFor`), drift line and circle over 100 m, rays capped 20000, 12 hues by `hueSlot`; `rtfm-wardrive-nodepos`), `terrain.ts` (AWS terrarium DEM z10, sources `wd-dem` and `wd-dem-shade`, mesh only after the DEM loaded, failed DEM tiles kept off the console; `rtfm-wardrive-exaggeration`), `sky.ts` (rx's time-of-day palette, dark cap). `LiveMap` re-adds its layers and re-applies visibility, terrain and sky after a basemap switch (`styleGen`). Radio contacts are dated by the radio's `lastmod` (`parseContact`), not the node's advert clock. **Drives and reports** (`src/wardrive/reports/`, shared by the page and the main app): `types.ts` (the server's drive and report shapes, `DrivesApi`, `queryString` with `drive` repeated, `CELL_SIZES`), `DrivesPanel` (list, pick, rename/notes, split at a `datetime-local` starting at the drive's middle minute, merge when `canMerge`, delete with a confirm), `ReportPanel` (cell size, the four sections, the four exports, a `cards` slot), `ReportShare` + `cards.ts` (Drive, Coverage and Weak spots cards on `renderCard`; figures per spec D7: Drive 5 (with nodes heard; the shared `drawCardChrome` draws up to 6), Weak spots time from `weak_spots.track_s` and the best node nearby; hide my position = no basemap and no names, shapes kept; `span` is a loop, a spread over a large report overflows the stack; the coverage card fits on cell centres), `pageDrivesApi.ts` (driver API through `wardriveCall`; `groups()` for the Reports tab's group filter, optional on `DrivesApi`) and `components/wardriveAdminDrivesApi.ts` (`api.wardriveAdmin(path, init)`); both download through `reports/saveExport.ts` (`fetch` + blob under the server's file name, the server's message on a refusal). Picked drives are cleared on a filter change (Tools page) and on another logged-in driver (page). Tools > Wardrive is `WardrivePage` (conversation type and sidebar key `wardrive`, id = tab `map` | `reports`, hash `#wardrive` / `#wardrive/reports`; the old `#wardrive-map` / `#wardrive-reports` parse to their tab and `resolveToolOrder` / `resolveHidden` rename the old tool keys through `RENAMED_TOOLS`; offered only with `wardriveEnabled`, icon `Car`) with Radix tabs over `WardriveMapPage` and `WardriveReportsPage` (panels without their own heading). The Map tab polls `api.getWardriveAdminLive` every 30 s (`LIVE_REFRESH_MS`) for **On the road now** and passes `live` (`{lat, lon, label}`) and `focus` to `CoverageMap`. Share cards that can be framed pass `framing={{ located }}` to `ShareCardDialog`, which lazily loads `share/FramingMap` (MiniMap in the card's map shape with the card's points as `framing-points`, added again on `onBasemapReapply`; the zoom is scaled by log2(690 / frame width)) and builds with `view` (`CardFrame`); `prepareMapView` / `captureBasemap` use that view instead of fitting. The report cards pass their located points (`cards.cardLocated`) and the view (not with hide my position). The page tags queue rows with a drive uid (`driveId.ts`: `newDriveUid`, `DriveIds` with the 10-minute gap) next to the message, never in it; `Queue.batchForRadio(..., oneDrive)` lets the uploader send one drive per batch (`drive_uid` only when set) while brokers read across drives. `map/hexgrid.ts` is CoreScope's grid (same vectors as `app/wardrive/hexgrid.py`: `tests/fixtures/wardrive_hex_vectors.json`). `run()` shows an action's error after the reload (the reload clears errors); a refused group rename puts the stored name back in the field. The retention row "Wardrive receptions and tracks" in `SettingsRetentionSection` is shown only with `wardriveEnabled`. `resolveToolOrder` (`utils/sidebarLayout.ts`) puts a tool missing from a stored order right after its nearest default neighbour that is there (`reconcileInPlace`); sections and favourite groups still append. Page details from the deferred-minors pass: `Companion.contacts()` reads the radio clock first (`CMD_GET_DEVICE_TIME`, 1.5 s, else offset 0) and `parseContact(frame, clockOffsetS)` puts `lastmod` on the page clock; `brokerFingerprint` (connection fields in a fixed order, no name) decides a forwarder rebuild; `Forwarder` takes `after` (its predecessor's `stop()`, which resolves once a row in flight is acked or kept), so a rebuilt forwarder never sends a row twice; `useAutoDiscover.available` also needs the engine to exist; the engine counts frames still in the radio chain as pending and a held-up cycle buys its floor from its first frame out; a refused trace ping drops only itself; `selectedCompanionIds` keeps full keys only; `LiveEntry.heardUsSnr` (set for answers to our trace) shows as "heard us at" in the log; `nodeHues(cvd, tone)` gives the CVD series in colourblind mode; `receptionsByNode(entries, drawn, all)` disambiguates discover prefixes against every known node through a per-length prefix index; selection pans carry the current mode's padding; backlog points below `BACKLOG_OUTLINE_ZOOM` cannot be picked; the served calibration is range-checked like the cached one; the radio panel says "Battery -" before the first stats answer.

**SNMP agent card** (`components/settings/SnmpAgentSettings.tsx`, rendered by `SettingsRadioAppSection` after the TEAM beacon card): self-contained, it loads and saves through `api.getSnmpAgent` / `api.saveSnmpAgent` (`/api/snmp-agent`) instead of `AppSettings`, and shows the listener state (running with request counters, the bind error, or off). Save is disabled until something changed.

`ContactInfoBody`'s Data region shows the **SNMP (LAN)** card for repeaters and room servers (`ContactSnmpSection` in `components/snmp/ContactSnmpSection.tsx`, field table and formatters in `components/snmp/snmpFields.ts`, which mirrors `app/snmp/mib.py`). It reads `api.getSnmpConfig`, saves with `api.saveSnmpConfig` (empty community = `null` = keep the stored one; the community is never returned by the API), polls with `api.pollSnmp` and shows the 22 values grouped. The form also sets scheduled polling (`poll_enabled`, `poll_interval_minutes`). `SnmpHistoryChart` (`components/snmp/SnmpHistoryChart.tsx`) charts stored polls from `api.snmpHistory` with a value picker and a 24 h / 7 d / 30 d range, using `ZoomableChart`; the section bumps its `version` prop after each poll to reload it. It sits outside the repeater login gate because polling is LAN only. "Ask node for its address" (`api.discoverSnmpAddress`) is the only action that transmits (one CLI command over RF), so it takes a second click; it only fills the host field.

**SNMP page** (`components/SnmpView.tsx`, Tools > SNMP, `#snmp`, lazy-loaded by `ConversationPane`): reads `api.snmpNodes` (`GET /api/snmp/nodes`, stored data only) into one table row per node. Columns sort through `sortSnmpNodes` (no value = last in both directions); the default order is status, so failing nodes (`snmpNodeStatus`: `last_error` set) come first and get a red row. The value columns are `OVERVIEW_VALUE_KEYS` looked up in `SNMP_FIELDS`, so labels and formatting come from `snmpFields.ts`. The arrow in a row, or a click on the row, calls `onOpenNode` (the buttons in the row stop the click), which opens the node page below. "Poll now" and "Poll all now" (one node after the other, in the shown order) call `api.pollSnmp` and patch the row from the response. Auto refresh (0 / 10 / 30 / 60 s, localStorage `rtfm-snmp-refresh-seconds`, default 30) only re-reads the list and skips a tick while a poll is in flight. The page must never call `api.discoverSnmpAddress`: that transmits over RF. The node name calls `onOpenContactInfo`. Wiring a Tools page touches `types.ts` (`ConversationType`), `utils/urlHash.ts`, `hooks/useConversationRouter.ts`, `utils/sidebarLayout.ts`, `Sidebar.tsx`, `ConversationPane.tsx` and `buddy/buddyLogic.ts`. Nothing is needed in the message loader: `isMessageConversation` (`hooks/useConversationMessages.ts`) is an allow list (`MESSAGE_CONVERSATION_TYPES`: `contact`, `channel` and `contact-info`, the last so a contact's messages are ready when its chat is opened from the contact page), so a new page type loads no messages. The loader treats a change between a chat and a non-chat page as a conversation switch even when the id is the same, because a page can share its id with a chat (the SNMP page of a node and that contact).

**Network scan page** (`components/LanScanView.tsx`, Tools > Network scan, `#lan-scan`, lazy-loaded by `ConversationPane`): `api.lanScanSuggestions` prefills the address field, `api.startLanScan` starts a server-side scan and `api.lanScanStatus` is polled every second while `running`. The app port (companion protocol) check is off by default and its warning stays visible: a stock MeshCore WiFi companion drops its connected app on a new TCP connection. The community field is sent with the scan and with **Set up SNMP** (`api.saveSnmpConfig` on the matched contact, polling off) and is never read back. The web config check (DMC observer status page) is off by default too; a host it found gets an **Open web config** link to `http://<ip>:<port>/` and is matched to its contact by `node_id`. `isMeshcoreHost` (MeshCore SNMP, a companion reply, or a web config reply) decides what shows by default; other SNMP agents and open non-MeshCore ports appear behind **Show other devices**. `snmpSetupState` decides the action per row (`no-agent`, `unavailable`, `new`, `set`, `elsewhere`). The page never touches the radio. Refusals of `POST /lan-discovery/scan` carry a server `code` and `params` next to the English `detail`; `ApiError.code` / `ApiError.params` hold them (`fetchJson` reads them from the body when present) and `utils/lanScanErrors.ts` `lanScanErrorText` maps the codes to `lan_scan_err_*` keys through `codedErrorText` in `utils/localizedError.ts` (the same file as `LocalizedError` / `errorText`, used for USB, serial and Wardrive position errors). An unknown code, an older server without codes or any other error shows the server's English text. A new server code needs a row in `LAN_SCAN_ERROR_KEYS` and a key in EN, NL and DE (`localizedError.test.ts` checks the keys and their `{params}`).

**Live signal card** (`components/mynode/LiveSignalCard.tsx`, on My Node above the radar): takes the page's `useRawPackets()` list (no extra subscription) and reads `api.getNoiseFloorHistory(window + 120 s)` once a minute (the server samples every 60 s). `summarizeSignal` is the pure part: points with an RSSI inside the window, the last packet, the peak, the newest noise sample at or before now, and margin = last RSSI minus that floor. Windows 2 / 5 / 15 min, a 2 s tick moves the axis. Colours come from `mynode/packetTypeColors.ts`, shared with the My Node charts.

**SNMP node page** (`components/SnmpNodeView.tsx`, `#snmp/<public key>`, its own lazy chunk): the conversation is `{type: 'snmp', id}` where id `'snmp'` is the overview and any other id is a node's public key (`parseHashConversation` / `getConversationHash`; the sidebar entry is current for both). `ConversationPane` keys the view by that id. It finds its node in `api.snmpNodes` and loads `api.snmpHistoryRange(publicKey, start, end?)` for the selected window (`TimeRangeSelector`, stored under `rtfm-snmp-node-window`, default 24h; presets send only `start`, Custom sends both and loads nothing until Apply). The charts are data: `CHARTS` lists id, group, kind (`gauge`, `counter`, `airtime`) and field keys, and `buildChart` turns the history into series. `components/snmp/snmpSeries.ts` holds the maths: `toChartPoints` (gauges), `ratePoints` (a counter's increase between two polls per `scale` seconds; an interval with a lower uptime or a lower counter gives no point) and `countReboots`. The Rates / Totals switch (`rtfm-snmp-node-counters`) only affects counter and airtime charts. `SnmpSeriesChart` is the shared Recharts chart (one series = filled area, several = lines, inside `ZoomableChart`); `SnmpHistoryChart` on the contact card uses it too. `components/snmp/snmpNode.tsx` has what both SNMP views share (`snmpNodeStatus`, `SnmpStatusBadge`, `applySnmpPoll`, `snmpNodeName`) and `SnmpRefreshSelect.tsx` the shared auto refresh setting. The latest values block is `SnmpLatestDashboard` (`components/snmp/SnmpLatestDashboard.tsx`) on a wide screen: cards by meaning (radio traffic as a received/sent by flood/direct table, signal and air time, system, packet filter and companion receive filter drops as bars sorted high to low with rules at 0 behind a toggle, memory, MQTT, duty gate, companion), yes/no settings as chips, `total_air_time_secs` labelled TX air time (the firmware only adds completed transmits to it). Below `MOBILE_QUERY` (`useIsMobile`) it falls back to the plain `SnmpValueGroups` list. Each value keeps its `snmp-row-<key>` test id. Like the overview, this page must never call `api.discoverSnmpAddress`.

**Fleet page** (`components/FleetView.tsx`, Tools > Fleet, `#fleet`, lazy-loaded by `ConversationPane`): reads `api.fleetAssets` (`GET /api/fleet/assets`, stored data only, no radio) into one table row per asset. The conversation is `{type: 'fleet', id}` where id `'fleet'` is the list, `'new'` the empty form and any other id an asset id (`parseHashConversation` falls back to the list for anything else). Search, status filter, sort, the name shown for an asset, the owned-node rule and the CSV builder are pure functions in `components/fleet/fleetShared.tsx` (`filterFleetAssets`, `sortFleetAssets`, `fleetAssetName`, `ownedKeysWithoutAsset`, `buildFleetCsv`); the exports cover the rows on screen. "Add my owned nodes" uses the same owner keys as the sidebar's Owned section (`config.public_key` plus `health.radio_identity.owned_keys`) and posts them to `api.addFleetAssetsFromContacts`. There is no WebSocket event: the page loads on mount and after its own writes, plus a Refresh button.

**Fleet asset page** (`components/FleetAssetView.tsx`, `#fleet/<id>` and `#fleet/new`, its own lazy chunk, keyed by id so no state lingers): one form for create and edit. `changesOf` sends only the fields that differ from the loaded asset, with an emptied field as null; create goes to the new asset's page. The "On the mesh" box is read-only and shows the asset's `contact`. Delete takes two clicks.

**Fleet log, health and attention** (plan 31 phases 2 and 3a): `components/fleet/FleetAssetTimeline.tsx` lists `api.fleetAssetEvents` and adds or removes entries; rows the server wrote for a status or holder change have no summary and render as "old → new" (statuses translated). The asset page bumps `logVersion` after a save or a log change, which re-reads the log and the asset; only the FIRST read fills the form (`formFilled`), so a re-read never undoes typing. The form and the sections after it share one column, and the log and vault sit OUTSIDE the asset `<form>` because the vault gate is a form of its own. `fleetAttention(asset, settings, now)` in `fleetShared.tsx` is the single place for the "needs attention" rules (lost, stolen; for a deployed asset with a key: silent, battery, firmware via `firmwareMatches`); the list and the asset page both call it with `api.fleetSettings`. The rules use `asset.health` and `asset.contact`, which the server fills from stored data.

**Fleet key vault** (plan 31 phases 4 and 5): shown only when `api.fleetVaultStatus` says `enabled`; otherwise `FleetAssetSecrets` and `FleetVaultPanel` render nothing. The session token lives in `utils/fleetVault.ts`, a module variable with `useSyncExternalStore`: memory only, never localStorage or the URL, so a reload locks the tab. `api.ts` adds it as `X-Fleet-Vault-Token` through `fleetVaultHeaders()`. `components/fleet/FleetVault.tsx` holds `useFleetVaultStatus`, `FleetVaultGate` (set-passphrase form on first use, unlock form after; warns when `window.isSecureContext` is false) and `vaultCall`, which drops the token when a request answers 401 so every vault section on screen locks together. `FleetAssetSecrets` lists kind, label and date, fetches a value only on Reveal, and offers key generation while the asset has no public key (`onAssetChanged` puts the new key in the form). `FleetVaultPanel` (a `<details>` on the list page) has lock, passphrase change, export (download), import (file input) and the audit table. A secret value must never be put in state that outlives the row (it is dropped on Hide and on unmount), in a toast, or in a log.

**Fleet config library** (plan 32 phase 1): `components/fleet/FleetAssetConfigs.tsx` is the Configs block on the asset page (history, import, view by section, compare, export, "save as template", "create from a template"); `components/FleetTemplatesView.tsx` is the templates page (`#fleet/templates`, conversation id `templates`, its own lazy chunk). Both work with the vault switched off. The pure helpers are in `components/fleet/fleetConfigShared.ts`: `configSections` (document to rows), `diffConfigs`, `configFilename` (a toolbox file is named `config-<role>-<name>.json`, like the toolbox's own export) and `roleFromFilename`. A stored document holds `{"$secret": id | null}` where the file had a secret, so the frontend never has a secret value to show: it renders "Secret, in the vault" or "Secret, not stored", and compares secrets by vault id only. `api.importFleetConfig` sends the vault token when there is one; the answer's `secrets_left_out` drives the warning under the list. "Export with secrets" is only rendered while the vault is unlocked and needs two clicks. An opened config also shows "What the node reported" (`ConfigReportedView`, plan 32 phase 2): it calls `api.fleetConfigReported` (`GET /api/fleet/configs/{id}/reported`), which compares on the server with stored pane snapshots and SNMP polls only. The view lists the rows that differ, counts the ones that are the same, names the settings without a stored report, and shows a sentence instead of a table for the statuses `nothing_stored`, `no_public_key` and `not_a_device_file`. A pane source is labelled with the repeater page's own title key (`repeater_<kind>_title`).

**Config over a USB cable** (plan 32 phase 3): `components/fleet/FleetUsbDevice.tsx`, at the end of the Configs block (`FleetAssetConfigs` passes `assetPublicKey`, `onAssetChanged` and `onLogChanged` from `FleetAssetView`). `utils/serialCli.ts` is the transport only: `webSerialStatus()` (`no_api` / `insecure` / `ok`; Web Serial needs Chrome or Edge and a secure context), `SerialCli` (writes `<command>\r`, waits for the echo, then takes what follows `  -> ` up to `\r\n`; 5 s per reply, 100 ms between commands, one command at a time; null on no answer) and `commandAllowed`, which mirrors the server's `command_allowed` and refuses before anything is written. `utils/fleetUsb.ts` has `readDevice` (rounds of `api.fleetDeviceReadStep`) and `runApply` (per step: send, read back when `check === 'value'`, `api.checkFleetApplyStep`, stop at the first not-ok, then `api.logFleetConfigApply` with the `display` strings). The server decides everything; nothing in the frontend parses a device reply. Rules the component keeps: the two ticks (private key, radio) start off and any change of tick or config drops the plan; "Prepare" always reads the device again first; Send is disabled until the confirm box is ticked; a step's `command` (which can hold a secret) is sent but never rendered, `display` is; a read is stored only when the device's key is the asset's, or the asset has none and "give this asset the device's public key" is ticked. The port is closed on Disconnect and on unmount. Tests: `test/serialCli.test.ts` (a fake port that echoes and answers in pieces), `test/fleetUsb.test.ts`, `test/fleetUsbDevice.test.tsx` (mocks `utils/serialCli`). The plan, confirm and run part is `components/fleet/FleetApplyPlanView.tsx`, shared with the wizard; the parent keys it by a plan counter so a new plan never inherits a tick or a result.

**Web config on the LAN** (plan 32 phase 4): `components/fleet/FleetLanDevice.tsx`, after the USB part of the Configs block. The browser never talks to the node: it gives the LAN address (remembered per asset in localStorage, `rtfm-fleet-lan-host-<id>`, try/catch), calls `api.fleetWebconfigRead` / `api.fleetWebconfigPlan`, and runs the plan through `FleetApplyPlanView` with `transport={{runStep, transport: 'webconfig'}}`, where `runStep` is `api.fleetWebconfigStep` (the server sends, waits and reads back; `runApply` then skips its own send and check). Start and stop (`api.startFleetWebconfig` / `stopFleetWebconfig`, the only radio use) need a second click on the same button, with a warning shown after the first; the start reply's address fills the host. Read, prepare and store are disabled until the vault is open and a host is typed. There is no private key tick here: the private key is never set over the LAN.

**Onboarding wizard** (plan 32 phase 6): `components/FleetOnboardView.tsx`, `#fleet/onboard` (conversation id `onboard`, its own lazy chunk, opened from the Fleet page's "Onboard a device"). Sections appear in order as each step is done: connect and read; asset (`api.fleetAssetForKey` on the device key, else create: device key kept, or `api.createFleetAsset` without a key then `api.generateFleetKey(id, '', 1)`, which needs the vault open); "before" snapshot (only when the device's key is the asset's; with a new key it is skipped and says why); wanted config (`api.createFleetConfigFromTemplate(asset, templateId | null, values, label, withKey)`; no template and no new key means nothing to apply); apply (same ticks, off, and `FleetApplyPlanView`); compare (a fresh read plus `apply-plan`: no steps = same, only `prv.key` with `rekey` = restart pending, else differs) with an "after" snapshot; finish (`api.updateFleetAsset` status, which logs the status change, plus a `note` event). It never sends anything outside what `FleetApplyPlanView` and `readDevice` send.

`ContactInfoBody`'s Identity region shows the **Fleet** section for full-key contacts (`ContactFleetSection` in `components/fleet/ContactFleetSection.tsx`): it asks `api.fleetAssetForKey`, then offers "Add to fleet" or shows the status with "Open fleet record". The open button needs `onOpenFleetAsset`, threaded from `App` through `ContactInfoPane` / `ContactInfoView`; the chat window passes none, so it shows no button there. Tests that render the contact pane with a mocked `api` need `fleetAssetForKey` in the mock.

`ContactInfoBody`'s Network region lists **Message routes (scored)** from `analytics.path_scores` (`ContactPathScore` in `types.ts`, from `GET /contacts/analytics`): hops via `parsePathHops`, `Flood` for `path_len` -1, `(direct)` for an empty path, then `contact_path_score_detail` (score as a percentage, delivered/attempts, last trip time) and the last-used time. Rows carry `data-testid="contact-path-score"`. Display only; the backend does the scoring (plan 28 item 1.15).

`ContactInfoBody`'s Network region shows **Suggested routes** for companions (`ContactRouteSuggestionsSection` in `components/ContactRouteSuggestions.tsx`, contact type 1 with a full key) from `GET /api/contacts/{key}/route-suggestions` (`api.contactRouteSuggestions`, `ContactRouteSuggestions` in `types.ts`). Each row has a **Use** button that calls `api.setContactRoutingOverride(key, suggestion.route)`; nothing is applied otherwise. **Check with analyzer** refetches with `validate=true` and shows the verdict per route; the hint names the analyzer host because that request sends the contact key and hop IDs to it. The section is hidden when there are no suggestions.

Clicking a contact's avatar in `ChatHeader` or `MessageList` opens a `ContactInfoPane` sheet (right drawer) showing comprehensive contact details fetched from `GET /api/contacts/analytics` using either `?public_key=...` or `?name=...`:

- Header: avatar, name, public key, type badge, on-radio badge
- Info grid: last seen, first heard, last contacted, distance, hops
- GPS location (clickable → map)
- On-demand LPP telemetry: "Request" button fetches `POST /contacts/{key}/telemetry`, displays sensor readings via `LppSensorRow`, optional GPS mini-map (Leaflet), and history chart (Recharts). Opt-in tracking toggle uses `POST /settings/tracked-telemetry-contacts/toggle`.
- Favorite toggle
- Name history ("Also Known As") - shown only when the contact has used multiple names
- Message stats: DM count, channel message count
- Most active rooms (clickable → navigate to channel)
- Route details from the canonical backend surface (`effective_route`, `effective_route_source`, `direct_route`, `route_override`)
- Advert observation rate
- Nearest repeaters (resolved from first-hop path prefixes)
- Recent advert paths (informational only; not part of DM route selection)
- User annotations (`ContactAnnotations` section): notes, owner info (free text), an owner pubkey pointer (validated against known contacts; the owner name links to open the DM conversation via `onOpenConversation`), an "Owned nodes" reverse list (contacts whose `owner_key` equals this contact, opened via `onOpenContactInfo`), manual fallback GPS, and a battery chemistry override (`lipo`/`lifepo4`/`lipo_hv`/`nmc`, or "Use global default" which clears it to `null`). All save via `api.updateContactAnnotations` (`POST /contacts/{key}/annotations`); the live `contact` WS update reseeds the fields.
- `manual_location_first` (app setting, Settings > Map and location): `useContactsAndChannels` returns contacts with the hand-set location in `lat`/`lon` (`withManualLocation` in `utils/pathUtils.ts`; the advertised pair moves to the browser-only `advert_lat`/`advert_lon`), so consumers need no rule of their own. The stored list behind `setContacts` is untouched. Code that fetches contacts itself must call `withManualLocation` before placing them; use `isManuallyPlaced` for a "manual" label.
- Contact link (`ContactLinkShare`, below telemetry sharing): "Show contact link" calls `api.getContactUri` (`GET /contacts/{key}/contact-uri`, read from the radio's stored advert) only when clicked, then shows the `meshcore://` link read-only with a copy button; the backend error (for example no stored advert) is shown inline. Settings > Radio > Identity uses the same component with `api.getOwnContactUri` (`GET /radio/contact-uri`). No QR code for contact links (QR is only used for communities, see below).
- Communities (`CommunitiesPanel`, Channels > Import / Export > Communities tab): join by pasted QR JSON, camera scan or an uploaded QR image; per community add hashtag channels and export. The export (`GET /communities/{id}/export`, contains the secret) is fetched only when "Show QR code and JSON" is clicked; it offers copy JSON, download JSON and download PNG. QR helpers in `utils/communityQr.ts`: `uqr` renders (SVG for display, canvas PNG for download); `zxing-wasm/reader` scans, imported lazily with its `.wasm` bundled through Vite `?url` (`prepareZXingModule` `locateFile`), so scanning never fetches zxing-wasm's default jsDelivr URL. Camera scanning needs a secure context (HTTPS or localhost).
- Telemetry sharing (`ContactTelemetryPermissionsControl`, under radio residency): Battery / Location / Environment toggles that save via `api.setContactTelemetryPermissions` (`POST /contacts/{key}/telemetry-permissions`). Shows `telemetry_perms` when set in the app, else the radio's `(flags >> 1) & 7`; optimistic, reverts on error, and toasts when the contact is not on the radio yet.

Map links have three modes (`MapLinkMode` in `map/controls/MapControls.tsx`): `liveness` (client-side from live packets), `advert` (`/packets/advert-links`) and `traffic` (`/packets/traffic-links`, the per-packet edge log). The two server modes share the `map/layers/advertLinksLayer.ts` controller (traffic uses id prefix `rt-traffic-links` and a green line) and a link-age window from `map/linkAge.ts`: it follows the node "Heard since" window unless the user turns that off in `LinkAgeControl` and picks an own preset or From/To (persisted keys `remoteterm-map-link-age-*`). Clicking a server link opens a popup (`map/linkPopup.ts`) whose "Details" calls `onOpenLink` (threaded `ConversationPane` -> `MapView`) to open `#link/<a>/<b>`. The layer click listeners are bound once in `handleReady`, so they call the latest popup handler through a ref.

Effective map location is resolved by `getEffectiveLocation` in `utils/pathUtils.ts` (advertised coords win when valid, else manual coords). `MapView` projects it onto contacts so a manual-only node is mappable; the node popup shows a notes snippet, owner link, and a "Details" button that opens `ContactInfoPane` (`onOpenContactInfo`, threaded `App` → `ConversationPane` → `MapView`). The node popup is the React component `map/NodeMapPopup.tsx`, laid out per node type (repeater, companion, room server, sensor); `MapView.buildContactPopup` renders it into the MapLibre popup with `createRoot` + `flushSync` (so MapLibre measures real content) and the popup close handler unmounts it. It sits outside the app tree, so `t` is a prop. All its data is already in `MapView` (contact, latest telemetry, own radio position, neighbour count from the drawn advert/traffic links) except the advert rate: one `GET /contacts/analytics` per open, aborted on close. The recency dot (`recencyTier` over `mapColors.recency`) and the icon ring (`drawnRoleColors`) take the colours actually drawn, so they match the marker in colourblind mode too. MapLibre popup colours live in the unlayered `map/maplibreTheme.css` (imported after `maplibre-gl.css` in `MapSurface`): rules for MapLibre classes inside the Tailwind utilities layer (`styles.css`) lose to MapLibre's unlayered stylesheet regardless of specificity. Link/path drawing uses the same effective location: `resolveNodeCoord` (also in `utils/pathUtils.ts`) resolves a graph node id to coordinates for the liveness-links layer and packet-path pulses, so a manual-only node is drawn into paths too (not just placed as a marker). Discovery mode's packet-reveal gate (`resolvePacketContacts`) uses `hasEffectiveLocation` for the same reason, so a manual-only node is revealed by packet playback.

The shared-locations overlay (`map/useSharedLocations.ts` + `map/layers/sharedLocationsLayer.ts`) fetches `GET /messages/locations` for the map window (`sinceCutoffSec`/`sinceUntilSec`) while its FAB toggle is on (`remoteterm-map-shared-locations`, plus `-all` for every share). `MapView` calls `attach(map)` in `handleReady` and `reattach()` in `handleBasemapReapply`; the pin popup's "Open in chat" uses `onNavigateToMessage` (threaded `App` → `ConversationPane` → `MapView`, same target shape as search). Position text in map popups, contact info, chat location cards and the location picker goes through `formatCoordinates(lat, lon, useCoordinateFormat())`; wire formats (`buildMarkerPayload`) stay decimal.

The Beacons overlay (`map/useTeamBeacons.ts` + `map/layers/teamBeaconsLayer.ts`) follows the same shape for MeshCore TEAM traffic: it fetches `GET /messages/beacons` for the map window while its toggle is on (`remoteterm-map-beacons`, plus `-trails` to fetch every beacon and draw per-sender tracks), and `MapView` calls its `attach`/`reattach` next to the shared-locations ones. Popup DOM helpers shared by both overlays live in `map/locationPopup.ts`. Chat cards for the same payloads are rendered by `TeamPayloadMessage` in `MessageList.tsx` from `utils/teamPayloads.ts` (parser, mirror of `app/team_payloads.py`) and `utils/teamPayloadText.ts` (translated status phrases, also used by the popups and by `ContactBeaconHistorySection` in `ContactInfoBody.tsx`). A new layer is a `MapLayerRow` in `buildMapPanelContent` (`map/controls/mapPanelContent.tsx`); its id in `LAYER_ORDER` (`map/controls/mapPanelTypes.ts`) gives its place in the Layers panel (an unknown id goes last). TEAM cards do not depend on the rich-payload preference (`renderTeamPayload` runs before it). Sending: `LocationPickerModal` offers the TEAM waypoint and TEAM beacon formats when `teamFormatsAllowed` (private channel, not Public, not hashtag), and the Share location menu in `ChatHeader` adds "Beacon: my radio location" / "Beacon: my current GPS" entries under the same condition. All of them call `onInsertLocation(lat, lon, label, format?)` with a `TeamLocationFormat` (`{ teamWaypointType }` or `{ teamBeacon: true }`), and `handleInsertLocation` in `hooks/useConversationActions.ts` then appends `buildTeamWaypointPayload()` or `buildTeamTelemetryPayload()` (mirror of the backend `encode_telemetry`, radio battery from `health.radio_stats.battery_mv`) to the composer. Nothing is sent until the user presses Send; the periodic `#TEL:` beacon is configured in `components/settings/TeamBeaconSettings.tsx` (mounted in `SettingsRadioAppSection`). A contact's `vessel_type` (select in `ContactAnnotations`) overrides the beacon icon via `teamBeaconIcon(beacon, vesselType)`.

The Trackers overlay (`map/useTrackers.ts` + `map/layers/trackersLayer.ts`, section id `trackers`) shows ATAK users (TAK-MESHCORE), MeshCore SAR fast-GPS beacons, MeshCoreNG trackers and ATAK map objects from `GET /trackers` while its toggle is on (`remoteterm-map-trackers`, plus `-trails` for every fix as a track). Dots use ATAK team colours (`trackerColor`), SAR beacons and MeshCoreNG trackers each their own colour, objects a purple circle. While the map window ends "now" the hook merges WS `tracker` events (`utils/trackerEvents.ts`, emitted from `useWebSocket.ts`) without refetching (`mergeTrackerPosition` drops fixes that left the window and caps the list at the server's 5,000). The panel says how many ATAK messages could not be read (`counts.encrypted`). `ContactTrackerFixesSection` in `ContactInfoBody.tsx` lists a contact's MeshCore SAR fixes (`GET /trackers?identity=<key prefix>&source=sar_fast_gps`). `components/settings/TakStreamStatus.tsx` (in `SettingsRadioAppSection`) reads `GET /tak-stream/status`; the TAK Stream itself is switched by an environment variable, so the card has no toggle.

GPX export (Tools menu, `fabs.gpxExport` / `onExportGpx` in `map/controls/MapControls.tsx`, a plain `menuitem`, not a `menuitemcheckbox`: its `active` is left `undefined`): `MapView`'s `handleExportGpx` re-derives the raw (pre-effective-location) contact objects behind `mappableContacts` via `contactByKey`, so the pure `utils/gpxExport.ts` (`buildNodesGpx`) can tell an advertised location from a manual-fallback one (noted in the waypoint `<desc>`) from the original `lat`/`lon`/`manual_lat`/`manual_lon` fields. It best-effort calls `api.bulkContactUris` (`POST /contacts/bulk-contact-uris`) for a `meshcore://` link per node from stored raw adverts (never the radio); a lookup failure still downloads the GPX, just without links. Downloads `rtfm-ev-nodes-<date>.gpx` (waypoints only, no tracks; a node with no usable location is skipped).
The relay-signal overlay (plan 21 S2; `map/useRelaySignal.ts` + `map/layers/relaySignalLayer.ts`) fetches `GET /packets/relay-reception` (`api.getRelayReception`, `limit=1`: only the per-relay summary is used) for the map window while its FAB toggle is on (`remoteterm-map-relay-signal`), re-fetching every 60 s for open-ended windows. `buildRelaySignalFeatures` places a summary row at its `resolved_pubkey` contact from `mappableContacts` (manual locations and the map filters applied), colours it with `snrColor` from `map/packets/packetAnimMath.ts` and sizes it by `relayRingRadius(receptions)`; unresolved, colliding or unlocated relays are counted as `unplaced`, the direct (no relay) row is skipped. The ring layer is inserted below `rt-nodes` and has no click handler, so node popups are unchanged. It is the `relay-signal` row of the Layers panel. Every layer row's settings and every Filters section fold shut from a chevron (`aria-expanded`); the folded ids are kept per browser in `remoteterm-map-collapsed-sections` (a JSON string array, all open by default) and a folded body is not mounted.

The guessed-locations overlay (pure logic in `map/guessedLocations.ts`, layer in `map/layers/guessedLocationsLayer.ts`, wired by `map/useGuessedLocations.ts`) estimates a position for a contact with no effective location: it fetches `GET /contacts/repeaters/advert-paths` (despite the name, this returns paths for all contacts) while its FAB toggle is on (`remoteterm-map-guessed-locations`), then for every unlocated contact heard in the last 24h, resolves each known path's `next_hop` (the hop nearest the origin — RTFM-EV stores `path_hex` as `origin -> ... -> self`, the opposite array convention from meshcore-open's own reversed `Contact.path`) against a same-render index of located repeaters, using only 2-/3-byte hops (1-byte hops collide too often). Anchors farther apart than `2 * ESTIMATED_LORA_RANGE_KM` (a fixed 15 km estimate, not a live radio read, so the layer still works with no radio connected) are dropped as mutually inconsistent; the guess is placed 330 m off a single anchor or 80-120 m off a weighted centre of several (biased toward the freshest anchor, normalized by the true weight sum — see the module doc for the divide-by-anchor-count bug this fixes relative to meshcore-open), at an angle seeded from the contact's public key so it is stable across renders. Guesses are drawn as a hollow "~" marker (never a filled circle, so they cannot be mistaken for a real position), shown at every zoom level with a name/ID-tag label that follows the map's node-label mode and `LABEL_MIN_ZOOM` (layer placed below `rt-node-labels` so real node labels win collisions), and are never persisted, exported or sent anywhere.

The antenna-register overlay (`map/useAntennaRegister.ts` + `map/layers/antennaRegisterLayer.ts`) shows registered transmitters from the backend cache (`GET /antenna-register/sites/all`, compact rows, while its FAB toggle `remoteterm-map-antenna-register` is on; section id `antenna-register` in the Overlays group). Speed: the site list is cached at module level (survives toggles and map remounts); a switch-on with a cache only calls `GET /antenna-register/status` and refetches when `last_synced_at` changed. The GL source gets every site once (`maxzoom: 12`, points overzoom), toggling is a visibility change and the band picker (`remoteterm-map-antenna-register-band`, `868` | `433`) is `setFilter` + paint (`antennaBandFilter` / `antennaBandPaint` on per-feature `b868` / `k433`), so neither sends data to the GeoJSON worker again (re-toggle measured ~0.2 s vs ~0.9 s before in headless Chrome). Band groups are `ANTENNA_BAND_GROUPS` (868: backend bands `700`/`800`/`900`, red; 433: `450` orange, `amateur`-only sites a hollow purple ring because the register has no band or power for them); the popup lists only the chosen band's transmitters. deck.gl slot `antennas` (`map/layers/antennaDeckLayer.ts`): with 3D buildings on (`buildings` in MapView) a stick from the ground to `max_height_m` plus a dot at the top; with radiation patterns on (`remoteterm-map-antenna-patterns`, `-zoom` 8-18 default 12, `-level` -30/-40/-50/-60 dBm default -40) the hook fetches `GET /antenna-register/sites/full` for the view padded 25% once the zoom reaches the chosen level and draws `buildPatternPolygons` (`map/antennaPatterns.ts`: free-space reach to the chosen level from dBW ERP, an assumed 65 degree wedge per sector bearing or a circle for omni, at ground level in 2D and antenna height in 3D). The fill is depth-tested and depth-written so overlapping wedges show as one even layer instead of stacking to solid colour; the open popup's site gets white wedge outlines. Dots sized by the site's strongest antenna (dBW), inserted below `rt-external` (else `rt-nodes`) so they never cover or steal clicks from nodes; `attach` in `handleReady` right after the external layer, `reattach` in `handleBasemapReapply`. A click fetches `GET /antenna-register/sites/{id}` and fills the popup (`buildAntennaSitePopup`). The cache is only filled by **Sync now** in `components/settings/AntennaRegisterSyncCard.tsx` (Settings > Map, so it works without a radio), which polls `GET /antenna-register/status` every 2 s while the backend sync runs.

The map screensaver (pure logic and camera runner in `map/screensaver.ts`, idle tracking in `map/useMapScreensaver.ts`, panel in MapView's extra FABs under the Display group as id `screensaver`) is per-browser: `remoteterm-map-screensaver` (on/off), `remoteterm-map-screensaver-mode` (`orbit` | `flyover`) and `remoteterm-map-screensaver-minutes` (1-120). Pointer (moves under 4 px are ignored), wheel, key and touch input on `window` (capture phase) resets the idle clock, which only runs while the tab is visible. On start it saves the camera and lifts 2D lock; orbit circles the open contact popup's position or the map centre, flyover reads `flyoverPoints(mappableContactsRef.current)` (heard nodes only) each leg. Each step is an `easeTo`/`flyTo` followed by a timer for its duration, not a `moveend` listener. Wake calls `map.stop()`, `jumpTo` the saved camera and re-locks 2D if tilt is off; a full-viewport overlay swallows the waking click. MapView's `moveend` skips `writeLastView` while it runs. The node popup's Orbit/Flyover buttons close the popup, then call the hook's `startAt(mode, lngLat)` (works with the toggle off; flyover passes the node as `flyFrom`, its first stop); such a manual run ignores pointer moves and stops on pointerdown/wheel/key/touch only. With `prefers-reduced-motion` the idle timer never starts it (the panel says so); the popup buttons still do.

Backend tile cache routing lives in `map/engine/tileProxy.ts`. `main.tsx` calls `loadTileProxyConfig()` once (`GET /tiles/config`); `SettingsTileCacheSection` calls `setTileProxyConfig` after every save so a toggle takes effect without a reload. `MapSurface` passes `transformTileRequest` as MapLibre's `transformRequest`, and the two direct style fetches (`basemaps.ts` recolour, `buildings3D.ts`) go through `proxiedUrl`. Only URLs starting with a `client_prefixes` entry of a `proxy: true` source are rewritten (to `./api/tiles/proxy/<source>/<path>`); anything with a query string, and every Esri URL, stays direct. The server's allow-list is the single source of truth; do not hard-code prefixes in the frontend.

State: `useConversationNavigation` controls open/close via `infoPaneContactKey`. Live contact data from WebSocket updates is preferred over the initial detail snapshot.

### Desktop full-page view vs. mobile Sheet

`handleOpenContactInfo` (`useConversationNavigation`) forks on `useIsMobile()` (`max-width: 768px`, from `map/controls/breakpoints.ts`):

- **Mobile** keeps the `ContactInfoPane` Sheet (right drawer) described above, via `infoPaneContactKey`.
- **Desktop** navigates to a routed full-page view: a new `contact-info` conversation type (`#contact-info/<pubkey>/<label>`, wired through `urlHash.ts` and `useConversationRouter` phase-2 resolution like `#contact`). `ConversationPane` renders `ContactInfoView`, which uses the full width of the content area and lays the sections out in three curated columns (Identity & actions / Your data & telemetry / Network & activity).

The section stack is shared: `ContactInfoBody` (region-aware: `all` for the Sheet's single column, `identity`/`data`/`network` for the desktop columns) is rendered by both `ContactInfoPane` and `ContactInfoView`. Both load data through the shared `useContactInfoData(contactKey)` hook. `ContactInfoBody` exports `contactTypeLabel` and the name-only helpers the pane still uses.

On desktop, a repeater (`type=2`) or room (`type=3`) `#contact/<pubkey>` link also renders `ContactInfoView` (desktop convergence in `ConversationPane`), so shared links no longer dead-end on a bare login. The login/dashboard is embedded inline as a minimizable region (`RepeaterDashboardBody` for repeaters, `RoomServerPanel` for rooms). Mobile keeps the standalone `RepeaterDashboard` / `RoomServerPanel` surfaces.

## Channel Info Pane

Clicking a channel name in `ChatHeader` opens a `ChannelInfoPane` sheet (right drawer) showing channel details fetched from `GET /api/channels/{key}/detail`:

- Header: channel name, key (clickable copy), type badge (hashtag/private key), on-radio badge
- Favorite toggle
- Message activity: time-windowed counts (1h, 24h, 48h, 7d, all time) + unique senders
- First message date
- Top senders in last 24h (name + count)

State: `useConversationNavigation` controls open/close via `infoPaneChannelKey`. Live channel data from the `channels` array is preferred over the initial detail snapshot.

## Repeater Dashboard

For repeater contacts (`type=2`) on **mobile**, `ConversationPane.tsx` renders `RepeaterDashboard` instead of the normal chat UI (ChatHeader + MessageList + MessageInput). On **desktop** the dashboard is embedded (minimizable) inside the full-page `ContactInfoView` instead - see "Desktop full-page view vs. mobile Sheet". The header (name/pubkey/status/actions) lives in `RepeaterDashboard`; the login form + pane grid live in `RepeaterDashboardBody`, which both the standalone view and the embedded region reuse.

**Login**: `RepeaterLogin` component - password or guest login via `POST /api/contacts/{key}/repeater/login`. The frontend sends exactly one request; the backend internally escalates a timed-out login to one flood retry (see `app/AGENTS.md` § "Server login route escalation"), so a single call may take up to two response windows. Do not add a client-side login retry loop on top - a `LOGIN_FAILED` result means the password was refused, not that the route needs another attempt.

**Dashboard panes** (after login): Telemetry, Node Info, Neighbors, ACL, Radio Settings, Regions, Advert Intervals, Owner Info - each fetched via granular `POST /api/contacts/{key}/repeater/{pane}` endpoints. The Owner Info pane consumes `owner_info_updated` / `stored_owner_info`: it notes when the repeater's reported owner was auto-saved to the contact (empty case) and offers an override button when a different value is already saved (which calls `api.updateContactAnnotations`). The Regions pane prefers the admin CLI hierarchy and falls back to the guest anon flood-allowed names, so its payload carries a `source` of `cli` or `anon`. Panes retry up to 3 times client-side. `Neighbors` depends on the smaller `node-info` fetch for repeater GPS, not the heavier radio-settings batch. "Load All" fetches all panes serially (parallel would queue behind the radio lock).

**Settings Editor pane** (`RepeaterSettingsEditorPane.tsx`, defs in `repeaterSettingsDefs.ts`): editable rows for the allow-listed settings, seeded from the Radio Settings / Advert Intervals / Node Info / Owner Info pane data, plus a "Read current values" button (`api.repeaterSettingsRead`, `get` only, not part of Load All). Every change goes edit -> confirm (setting, current value, new value, exact CLI command) -> `api.repeaterSettingSet` (one `set` + `get` read-back) -> result (ok / mismatch / rejected / unverified). Radio f/bw/sf/cr is one `set radio` behind a strong confirm (type the repeater name; stranding + reboot warning). The `observer` group (`SETTING_GROUPS` entry with `separateRead`, currently only `snmp` on/off) has its own Read button that calls `api.repeaterSettingsRead` with just its keys, is not covered by "Read current values", and keeps its rows locked until the repeater reported a real value, so a stock repeater is never sent the key. The client validators mirror `app/services/repeater_settings.py`, which stays the authority. After a verified read-back the hook's `applySetting` patches the matching read-only pane data (`applyReadbackToPaneData`).

**Actions pane**: Send Advert, Sync Clock, Reboot - all send CLI commands via `POST /api/contacts/{key}/command`.

**Console pane**: Full CLI access via the same command endpoint. History is ephemeral (not persisted to DB).

**History pane** (`RepeaterConfigHistoryPane.tsx`, plan 14): read-only list of the stored pane snapshots from `GET /api/contacts/{key}/repeater/config-history` (`api.repeaterConfigHistory`), grouped by kind in pane order (Node Info, Radio Settings, Advert Intervals, Owner Info, Regions), newest first, each diffed against the previous snapshot of that kind (`utils/deviceConfigHistory.ts`: `buildConfigHistory`, `formatConfigValue`); five per kind, then "Show all". `RepeaterDashboardBody` passes a `reloadKey` built from those panes' `fetched_at`, so it re-reads (DB only, no radio) after a pane fetch. `RoomServerPanel` reuses it full width under the room tools with `loadHistory={api.roomConfigHistory}` (`GET /api/contacts/{key}/room/config-history`, ACL snapshots), `noteKey="room_config_history_note"` and the ACL pane's `fetched_at` as `reloadKey`.

All state is managed by `useRepeaterDashboard` hook. State resets on conversation change.

## Sensor Dashboard (MeshCore 1.18 parity)

Sensor contacts (`type=4`) keep the normal chat, because stock sensors send their alerts as plain DMs (`SensorMesh::sendAlert`): `ConversationPane` inserts `SensorDashboardPanel` (collapsible, closed by default, label `sensor_dashboard_login`) above the message list, the way rooms get `RoomServerPanel`. The desktop `ContactInfoView` login region renders `SensorDashboardBody` for sensors too. `SensorDashboardBody` calls `useRepeaterDashboard(conversation, { role: 'sensor' })`, whose Load All fetches only `lppTelemetry`, `mma` and `acl` (a stock `simple_sensor` answers no status, neighbour, region or config request). Panes: LPP telemetry, `SensorMmaPane` (`api.sensorMma`, min/max/average over 24 h), ACL, `SensorPushPane` and the console. Remembered passwords use the `sensor` kind.

**Live push** (`SensorPushPane`, `utils/sensorPush.ts`): also on the repeater dashboard under LPP Sensors (`nodeKind="repeater"`, firmware 1.19+, repeater wording for the hint and errors). Lists the channels from the last LPP read; a `gps` channel (sensors on 1.19) asks for a distance in metres instead of a minimum change; tick channels and enter a minimum change each, with a live "x of 14 bytes" counter (`thresholdBytes` with the server's `supported_types` sizes). Save writes the thresholds (`PUT`), the switch saves then subscribes (transmits) or unsubscribes. The pane polls `GET .../sensor-push` every 30 s for the granted expiry, scope, last push and last error (`refused` / `no_reply` get a hint). Pushed readings land in the contact's telemetry history on the server.

## Companion command line (MeshCore 1.18)

- `CompanionCliConsole` (`target: {kind: 'radio'} | {kind: 'contact', publicKey}`, `cliSupported`) wraps `ConsolePane` with `useCliConsole` (in-memory history). Radio target calls `api.runRadioCli` (never transmits); contact target calls `api.sendRepeaterCommand` (txt_type 3 over the mesh). Without `cliSupported` (`health.radio_device_info.cli_supported`) it shows a "needs firmware 1.18" line instead. meshcomod gets it from v1.18.0.1. `meshcomod` (`health.radio_device_info.is_meshcomod`, passed by `MyNodeView` and `SettingsRadioSection`) adds `MESHCOMOD_CONTACT_CLI_COMMANDS` (help, status, mac, ota, wifi, tcp, ble, ok/cancel) to the radio target's type-ahead through `companionRadioCommands()`, which drops the DMC companion entries with the same syntax (`ota check` and friends); the backend sends those to the Meshcomod command contact, so they are never offered for a contact target or a stock radio.
- `settings/MeshcomodSettings` has a Full capture section: three checkboxes for the `full_capture_flags` bits and the lost-frame count (`rx_ring_drops`) while counting is on, shown when `full_capture_supported`, else a "not supported" line.
- `settings/CompanionFilterSettings` (Settings > Radio, under `MeshcomodSettings`) renders only when `health.radio_device_info.companion_filter_supported`. Every `api.*CompanionFilter*` call returns the full `CompanionFilterState` read back from the radio, which replaces local state; errors toast. History comes from `api.getCompanionFilterHistory` (re-fetched on range change and after each state change). Patterns and path prefixes are validated client-side (no spaces, byte length, whole hex bytes) before any call.
- Placements: Settings > Radio (`SettingsRadioSection`), My Node, chat contacts' info (`ContactInfoBody`, network region; `cliSupported` is plumbed through `ContactInfoView` on desktop and `contactInfoPaneProps` (`app/infoPaneProps.ts`) on mobile), and a DM header toggle (`ChatHeader` `cliConsoleAvailable/cliConsoleOpen/onToggleCliConsole`; `ConversationPane` swaps the message list and input for the console, keyed per contact, closed on conversation change).
- `ConsolePane` options: `commands` (type-ahead list, `COMPANION_CLI_COMMANDS` for companions), `title`, `confirmCommand` (return or resolve false to keep the command in the input). Suggestion list ids come from `useId`, so several consoles can be on screen. `isRiskyCompanionCommand` drives a `useConfirm()` question before `reboot`/`poweroff`/`shutdown`/`set radio <...>`/`set pin`/`set wifi.*`/`wifi.apply`/`wifi.clear` (the last two reconnect or drop WiFi on meshcomod), and meshcomod's `wifi off|apply|clear` and `ota update|url|start` (`tcp off` / `ble off` are not: the firmware asks for an `ok` itself). `CLI_COMMANDS` also holds the DMC firmware commands (categories `DMC ...`, descriptions end in `(DMC)` / `(DMC observer)`); `COMPANION_CLI_COMMANDS` holds the meshcomod additions (`(meshcomod)`), the DMC companion ones (`(DMC)`, shared ones `(DMC, meshcomod)`) and marks the settings meshcomod answers `Error: unsupported` with `(not on meshcomod)`.
- `ContactRemoteCliControl` (chat contacts, identity region): the Remote CLI permission switch (`api.setContactRemoteCli`); the app value `contact.remote_cli` wins over the radio's flags bit 0x10; turning it on asks first.
- `RemoteCliCommandRow`: `MessageList` renders an incoming `txt_type === TXT_TYPE_CLI_COMMAND` row as a dashed line (command, answered/ignored from `cli_permitted`) inside the same virtualizer wrapper, not as a bubble. `useRealtimeAppState` counts such rows as silenced: no unread, notification, sound, mention ticker or buddy event.

## Room Server Panel

For room contacts (`type=3`) on **mobile**, `ConversationPane.tsx` keeps the normal chat surface but inserts `RoomServerPanel` above it. There it is mounted with `autoLogin`: when `useRememberedServerPassword` has a stored password (`storedPassword`), one room login is sent on mount (guarded by a ref: at most once per mount, never retried after a failure, because every login is RF traffic). Once authenticated the panel shows **Sync Now**, which re-issues the login so the room server resends recent messages. The desktop `ContactInfoView` embed does not pass `autoLogin`. That panel handles room-server login/status messaging and gates room chat behind the room-authenticated state when required. On **desktop**, the room lands on the full-page `ContactInfoView` with `RoomServerPanel` embedded in the minimizable login region (see "Desktop full-page view vs. mobile Sheet").

`ServerLoginStatusBanner` is shared between repeater and room login surfaces for inline status/error display.

## Message Search Pane

The `SearchView` component (`components/SearchView.tsx`) provides full-text search across all DMs and channel messages. Key behaviors:

- **State**: `targetMessageId` is shared between `useConversationNavigation` and `useConversationMessages`. When a search result is clicked, `handleNavigateToMessage` sets the target ID and switches to the target conversation.
- **Same-conversation clear**: when `targetMessageId` is cleared after the target is reached, the hook preserves the around-loaded mid-history view instead of replacing it with the latest page.
- **Persistence**: `SearchView` stays mounted after first open using the same `hidden` class pattern as `CrackerPanel`, preserving search state when navigating to results.
- **Jump-to-message**: `useConversationMessages` handles optional `targetMessageId` by calling `api.getMessagesAround()` instead of the normal latest-page fetch, loading context around the target message. `MessageList` resolves the target to an index and calls `virtualizer.scrollToIndex(...)`, then applies a `message-highlight` CSS animation. A pending target suppresses the bottom-pin (see Virtualization below), since the around-load clears the list first and would otherwise be yanked to the newest message.
- **Bidirectional pagination**: After jumping mid-history, `hasNewerMessages` enables forward pagination via `fetchNewerMessages`. The scroll-to-bottom button calls `jumpToBottom` (re-fetches latest page) instead of just scrolling.
- **WS message suppression**: When `hasNewerMessages` is true, incoming WS messages for the active conversation are not added to the message list (the user is viewing historical context, not the latest page).

## Distress alerts

Detection runs on the server (see `app/AGENTS.md`); the browser only shows and sounds alerts. `stores/distressStore.ts` holds the known alerts (`useOpenDistressAlarms`, `useDistressForMessage`), fed by `DistressBanner`'s load of `GET /distress?limit=500` (on mount and when the tab becomes visible) and by WS `distress` / `distress_ack` in `useWebSocket`, which also emits the Buddy event `distress` when `notify` is set. `DistressBanner` (passed to `AppShell` as `distressBanner`, above the mention ticker) shows the newest open alarm with Open message (`handleNavigateToMessage`) and Show on map (`handleCoordinateClick`), both leaving Settings first like the buddy's jump, plus Acknowledge and Acknowledge all, and plays the siren (`lib/distressSiren.ts`, Web Audio, no sound file) for each new alarm with `notify`; the siren ignores per-chat sound mute and the active conversation, and has its own browser-local on/off and volume (`rtfm:distress-siren`). `DistressBadge` marks rows in `MessageList`. Buddy line kind `distress` has `group: null`, so group switches and quiet hours do not hold it back. Settings: `components/settings/DistressAlertSettings.tsx` in Notifications and sound (server switches via `/distress/settings`, siren prefs local). Labels: `utils/distressLabels.ts`; MECP codes are shown as sent (no code book is vendored).

## Node watch

Checks run on the server (see `app/AGENTS.md`). `components/nodeWatch/ContactNodeWatchSection.tsx` (contact page, identity column, after Fleet) watches a node (`PUT /node-watch/{key}` without body = type defaults), edits its rules (`draftToRules`: empty battery field = not used) and stops watching; `components/nodeWatch/NodeWatchSettings.tsx` is the body of the **Watches** page (`WatchesView`, Monitor group, `#watches`): the push switch, the watched nodes with state (name opens the contact page through `onOpenContactInfo`; **Edit rules** expands `ContactNodeWatchSection` in the row), **Watch another node** (a `<datalist>` of contacts by name, or a full key; a unique name or key shows `ContactNodeWatchSection` with its Watch button) and the last 10 alerts. In Settings > Notifications and sound (after Distress alerts) it gets `onOpenWatches` and shows only the intro, the push switch and an **Open Watches** button (AppShell `openWatches` > SettingsModal > SettingsLocalSection) and loads no list. Shared labels in `nodeWatchShared.tsx`. WS `node_watch` goes through `useWebSocket` to `utils/nodeWatchEvents.ts` (both views reload; a view's own change emits `null`) and, when `notify`, to the Buddy event `node-watch`: line kinds `watch-silent`, `watch-back`, `watch-battery`, `watch-snr` in the Buddy group `watch` ("Watched nodes and routes"). Push text: `I18nProvider` stores the `push_*` strings of the current locale for the service worker (`lib/pushI18n.ts`), which fills `i18n` keys from alert pushes.

## Link walk (`components/linkWalk/`)

One view, two entry points: the `link-walk` tab of `MeshHealthView` and `LinkWalkDialog` over the Node Map (**More > Link walk from here** in `NodeMapPopup`). `LinkWalkView` is controlled: the caller holds the centre node and puts it in the address, `#mesh-health/link-walk/<key>` (`meshHealthRoute` in `navigation/pageTabs.ts`) or `#map/walk/<key>` (`Conversation.mapWalkKey`). It keeps only the trail (`nextTrail`: a node already on it cuts it back, so the browser's back button shortens it too). Data: `GET /links/{node}`; it must stay passive, no button may fetch neighbours or trace. A new evidence kind needs `LinkEvidenceKind`, `KIND_STYLE` in `linkWalk.ts` and a `link_walk_kind_*` string. The drawing holds 12 links (6 under 480 px), the list all.

## Route watch

Checks run on the server (see `app/AGENTS.md`). `components/routeWatch/RouteWatchPanel.tsx` is the **Route watch** tab of Mesh Health (`MeshHealthView`, tab key `route-watch`, no shared time range: each route has its own window): push switch, **Add a route**, one card per route (traffic light from `lightClass`, state and quality, node chips struck through when not heard, counts, an incomplete-window note, the 30-day strip from `stripDays` (UTC), recent matches that open `RawPacketDetailModal` via `api.getPacket`), and the last 10 alerts. `RouteWatchEditor.tsx` edits nodes (a `<datalist>` of repeaters and room servers by name; a picked name resolves to its key only when no other relay has that name, else hex) and knobs, and runs `POST /route-watch/preview`. Entry points: **Watch route** per path in `PathModal` (`routeFromPath`: a hop with one matching relay becomes its full key, else the prefix; `match_width` = the path's hash width, at most 2) and in the `LinkDetailView` header (both ends, when neither is our own radio). Shared helpers in `routeWatchShared.ts` (`normalizeNode` mirrors the server). WS `route_watch` goes through `useWebSocket` to `utils/routeWatchEvents.ts` (the panel reloads; its own changes emit `null`) and, when `notify`, to the Buddy event `route-watch`: line kinds `route-down` and `route-back` in the Buddy group `watch` (label "Watched nodes and routes"), target Mesh Health on the Route watch tab (`#mesh-health/route-watch`). Push texts are the `push_route_watch_*` keys (stored for the service worker by `lib/pushI18n.ts`).

## Bookmarks

Bookmarks are stored server-side (`message_bookmarks`, see `app/AGENTS.md`); `Message.bookmarked` / `bookmark_note` come with every message. `MessageRowActions` offers **Bookmark** / **Remove bookmark** and, while bookmarked, a note editor; `MessageList` shows a filled bookmark icon (note as tooltip) next to the other badges. `utils/bookmarkActions.ts` (`toggleMessageBookmark`, `saveMessageBookmarkNote`) calls the API and emits a browser event from `utils/bookmarkEvents.ts`; `useWebSocket` emits the same event for WS `message_bookmark` and for `message_deleted` (the bookmark goes with the message). `useConversationMessages` patches loaded messages and its cache from that event, and `BookmarksView` drops, updates or reloads its rows, so no handler is threaded through App. `BookmarksView` (Tools > Bookmarks, `#bookmarks`, conversation type and sidebar tool key `bookmarks`) lists `GET /bookmarks` 50 per page with note edit, remove and Markdown / CSV export links; a click goes through `onNavigateToMessage`. In a chat, the filter menu's **Bookmarked only** (not persisted, reset on conversation change) lays the same view, scoped with `conversationKey`, over the message list; a click closes it and calls `jumpToMessage`, so a message outside the loaded window loads around it.

## Mentions page

`MentionsView` (Tools > Mentions, `#mentions`, conversation type `mentions`, sidebar tool key `mentions`) lists `GET /messages/mentions` newest first, 50 per page with **Load more results** paging by `(received_at, id)`, and a refresh button. Each `@[name]` is marked; a click goes through the same `onNavigateToMessage` as a search result. It is rendered by `ConversationPane` (lazy) and reads again when the radio name changes. No radio name: a hint instead of the list.

## MeshDeck

`MeshDeckView` (Tools > MeshDeck, `#meshdeck`, conversation type and sidebar tool key `meshdeck`, lazy in `ConversationPane`) shows columns side by side, each following a channel, a DM or room, or a keyword (`MeshDeckColumn` in `types.ts`). The column set comes from `GET /api/meshdeck` and every change is saved whole with `PUT /api/meshdeck`, 600 ms after the last edit and on leaving the page; a failed save shows a toast. Pure logic is in `utils/meshDeck.ts`: `deckColumnMatches` (channel / contact by key; keyword case-insensitively on the stored text, so a channel row's `Sender: ` prefix matches like Message Search, optionally narrowed to one channel), `deckHistoryParams` (the `GET /messages` query), `passesDeckFilter` (sender substring for every message; the hide kinds never hide your own sends, and `unscoped` only applies to channel messages), `mergeDeckMessages` (newest first, deduped by id, capped at `MESHDECK_COLUMN_CAP` = 400), `moveDeckColumn`, `sortDeckMessages` (the column's `sort`: `newest`, `oldest`, `heard` = `deckHeardCount`, `hops` = `deckFewestHops`, no path last; ties newest first), `deckLiveEdge` (top for newest, bottom for oldest, none for heard and hops) and `sortDeckColumns` (the header's one-off **Sort columns** by name, kind or latest message; ties keep the old order).

Each `MeshDeckColumnView` loads 50 messages (`MESHDECK_PAGE_SIZE`) on mount and when its target changes, with **Load older** paging on the last server row; history is filtered through `deckColumnMatches` too, because the server's search reads `user:`, `channel:` and `region:` as operators. Live updates come from `utils/messageEvents.ts`: `useRealtimeAppState` emits `message` (after its blocked-sender check), `acked`, `deleted` and `spam` events on `window`, and each column matches them in memory, so nothing queries the database per message. Messages stay newest first in state and are put in the column's order when rendering. A column scrolled more than 24 px from its live edge (the top, or the bottom when oldest first, which also stays pinned there and has **Load older** at the top) holds new matches in `pending` behind the **N new** pill (counted after the filter) and takes them in when the pill is clicked or the user scrolls back to the edge; in heard or hops order a match takes its place at once and there are no date separators. The column menu holds the sort choice; each column reports its newest loaded message (`onLatest`) for **Sort columns** by latest message. Cards (`MeshDeckCard`) render the body with `MessageCardBody`, exported from `MessageList.tsx` (rich payloads, reply quote without jump, chat markup, entities; hashtags not clickable), plus `DistressBadge`, `SignatureBadge`, hop count, heard count (`paths.length`, `acked` for your own sends) and time. A click on a card (not on a link or button inside it) calls `onNavigateToMessage`. The filter popover and the column menu (Move left / Move right / Remove column) are plain popovers in the column; columns also reorder by dragging the header (`MESHDECK_DRAG_TYPE`). Below `MOBILE_QUERY` the page shows one column with a switcher. A new column starts with the chat's hide filters (`hideSpam`/`hideDuplicates` only while Spam Guard is on). No composer: the page never sends.

## Contact Manager

`ContactsView` (`components/contacts/`, Library > Contact Manager, `#contacts`, conversation type and sidebar tool key `contacts`, lazy in `ConversationPane` through the `contactsPageProps` bundle App builds) lists every contact. Pure logic is in `utils/contactsTable.ts`: `buildContactRows` (label = nickname or display name, `blocked` by key or advertised name, group ids from `contact_groups`, hops from `direct_path_len`, last heard = `last_seen` or `last_advert`), `filterContactRows` (search on nickname, advertised name and key; type; state; group or "none"), `sortContactRows` (every column; missing values last in both directions; ties by label then key) and the export (`contactExportRecords`, `contactsToCsv`, `contactsToJson`: table fields plus nickname, notes, owner, owner key, positions and power source; contacts hold no secret). Rows are windowed with `@tanstack/react-virtual` (fixed 40 px rows, 84 px cards below `MOBILE_QUERY`, where the table becomes cards with a sort select so the page never scrolls sideways; the wide table scrolls inside its own container). On phones the header buttons are icon only, the three filters share one row and the bulk toolbar is one row that scrolls sideways, so the list keeps most of the screen. Name compares use one module-level `Intl.Collator` (`localeCompare` with options built a collator per call: seconds per sort with 3000 rows). `BulkDeleteContactsModal` is mounted only while open: closed, it still cost about 0.6 s per page render with 3000 contacts.

Bulk actions run through `utils/contactsBulk.ts` `runBulkInChunks` (chunks of 100, delete 25; a chunk that throws marks its keys failed and the run goes on) with a progress bar and a failure list: favorite/unfavorite (`POST /contacts/bulk-favorite`), radio residency (`POST /contacts/bulk-radio-policy`), delete (`POST /contacts/bulk-delete`, the `DeleteScopeOptions` picker inside the confirm, radio failures listed). Block/unblock and group add/remove are one settings PATCH each (`blocked_keys`, unblock also drops the contacts' advertised names from `blocked_names`; `contact_groups`), then `onVisibilityPolicyChanged`. Favorite, radio residency, block and delete ask through `useConfirm()`, and the text says when the radio's contact list changes. After a run the list is refetched. Nothing on the page transmits: trace, path discovery, telemetry and login stay on Contact info. Shift-click on a row box gives every row between it and the box clicked last the same state, in the order shown. **Add contact** and **Import link** open `NewMessageModal` on its contact tabs (prefill `{ tab: 'new-contact' }` with empty fields, or `{ tab: 'contact-link' }`). **Blocked and cleanup** (`ContactsMaintenance.tsx`) holds the blocked keys/names with unblock, `BulkDeleteContactsModal` and the bulk name lookup, which moved here from Settings > Contacts and channels; Settings keeps the discovery rules and links here (`onOpenContactsPage`).

Rename: `ContactRename.tsx` (`ContactRenameDialog`, and `ContactRenameButton` in the Contact info headers) saves `nickname` through `POST /contacts/{key}/annotations`; blank clears it.

## Dashboards

User-built pages (Tools > Dashboards; sidebar tool key `dashboards`, right after `my-node`, with one indented row per user dashboard from `lib/dashboards/useDashboardList`). Local only: everything goes through `/api/dashboards` (`api.listDashboards`, `getDashboard`, `createDashboard`, `saveDashboard`, `orderDashboards`, `deleteDashboard`, `resetDashboard`); nothing transmits. Types (`Dashboard`, `DashboardSummary`, `DashboardDoc`, `DashboardCard`, `DashboardTimeRange`) are in `types.ts`.

- **Document.** `DashboardDoc` = `{format: 'rtfm-ev-dashboard', version: 1, time_range, cards}`; a card is `{id, type, x, y, w, h, config}` on a 12-column grid. Only the desktop (`lg`) layout is stored; tablet (`md`, 6 columns, two half-width cards per row) and phone (`sm`, one column) layouts are derived from `stackOrder` (y, then x, then id). The built-in `my-node` row (`builtin: 'my_node'`) is not listed in phase 1.
- **Share format** (`lib/dashboards/shareFormat.ts`): an export is the doc plus `name`. `buildExport` runs each card's `exportConfig` (secrets such as channel keys must be removed there), `parseImport` mirrors the server rules (format, version, id/type patterns, bounds, unique ids, 60 cards, config at most 8192 UTF-8 bytes of compact JSON) and returns an i18n error key; unknown card types pass. Text codes are `RTFMDASH1:` + base64url(deflate-raw(UTF-8 JSON)) via `CompressionStream`.
- **Cards** (`components/dashboards/cardTypes.ts`, `cardRegistry.ts`): a `CardDefinition` has `type` (namespaced, e.g. `core.note`), `family`, `titleKey`/`descriptionKey`, default and min size, `defaultConfig`, `Render`, optional `Settings` and `exportConfig`; register it with `defineCard` in its family folder `cards/{core,mynode,app,entity}/index.ts` (phases 2-4 fill `mynode`, `app`, `entity`). A type the registry does not know renders `UnknownCard` and is saved and exported unchanged. Cards that need the same data use `useSharedQuery(key, fetcher, {refreshMs})` (`components/dashboards/data/sharedQuery.ts`): one request, one cached value and one timer per key, gone when the last card unmounts.
- **Layout helpers** (`lib/dashboards/layout.ts`): `toGridLayout`/`applyGridLayout` map to react-grid-layout items and back; `moveCard` (desktop buttons), `moveInStack` (phone/tablet up/down), `resizeCard` and `placeNewCard` (bottom-left, id from `crypto.getRandomValues` so plain-http installs work). Every step ends with react-grid-layout's `verticalCompactor`, so stored docs never overlap.
- **View** (`DashboardView`): loads the dashboard, then mounts `DashboardBody` (the grid container must exist when `useContainerWidth` mounts). react-grid-layout 2.x `Responsive` with breakpoints `{lg: 1024, md: 640, sm: 0}`; drag (title bar, `CARD_DRAG_HANDLE`) and resize only in edit mode on `lg`. Edit mode works on a draft; **Done** sends one PUT with the whole doc (a failure shows a toast and stays in edit mode), **Cancel** drops the draft. Changing the time range outside edit mode saves at once. The **...** menu has Rename, Duplicate, Export file, Copy code (opens `ShareCodeDialog`, which copies with `utils/clipboard.copyText`) and Delete; a deleted or missing (404) dashboard calls `onDeleted`, which `ConversationPane` turns into `#dashboards`. Each card renders inside its own error boundary.
- **List** (`DashboardsListView`, `ImportDashboardDialog`): New (name prompt), Import (file or code, preview of name and card count before anything is created), and **Change order** (`DragList`; `orderDashboards` gets every id, the built-in one kept in its slot). Create, rename, delete, reorder and import fire `notifyDashboardsChanged` (`lib/dashboards/events.ts`), which the sidebar and the list page reload on.

## Loading placeholders

`components/ui/skeleton.tsx` has `Skeleton` (a pulsing block, `aria-hidden`), `MessageListSkeleton` (chat bubbles, used by `MessageList` while the first page loads) and `PaneSkeleton` (title bar and text blocks, used by `ConversationPane`'s `LoadingPane` for lazy views, the channel and contact info panes, `ContactInfoView`, and the search and settings fallbacks in `AppShell`). Both wrappers are `role="status"` with the old loading text as `sr-only` label, so screen readers and `getByText` still find it. Spinners stay for actions in progress and for loading older or newer messages.

## Performance: radio queue now

`PerfRadio` (Performance > Radio link, and the Overview card) starts with `PerfRadioQueueNow`: `snap.radio.queue` (optional, `PerfRadioQueue`) as "Running: <operation> <time>" and "Waiting #n: <operation> <time>", or "Nothing is using the radio." Read-only. It refreshes with the snapshot poll.

## Channel data (developers)

`ChannelInfoPane` ends with `ChannelDataSendSection` (a closed `<details>`): data type (hex, default `FF00`) and payload (hex, spaces allowed), byte count against `MAX_CHANNEL_DATA_BYTES` (165, mirrors the backend), and **Send on air** (`api.sendChannelData`, `POST /messages/channel-data`). The button stays disabled for a payload that is empty, not hex or too long, and for data type 0. It transmits; nothing is stored.

## Companion bridge status

`settings/CompanionBridgeStatus.tsx` (Settings > Integrations, below TAK Stream) reads `GET /companion-bridge/status` once: address and client count, "read-only" when `allow_send` is false, the connected apps, or the env var hint when it is off. No switch: the bridge is env-only.

## Multi-radio mode (`src/gateway/`)

Only active behind the multi-radio gateway (backend `app/gateway/`, `MESHCORE_MULTI_RADIO=true`). In single-radio mode every helper here is a no-op and nothing renders.

- **Page context.** `index.html` loads `./radio-context.js` (classic script) before the bundle. The tag carries `vite-ignore` so Vite leaves it alone without a "can't be bundled" notice (Vite strips the attribute from the page it serves or builds); it must stay a classic script, because a module script is deferred and would run after the inline script that follows it. `public/radio-context.js` is a comment only. The gateway serves its own version, which sets `window.__RTFM_GATEWAY__`. Read it only through `getGatewayContext()` in `gateway/context.ts`: `page` is `'workspace'` (one radio's app under `/r/<key>/`) or `'radios'` (the radios page at `/gateway/`), `base` is the relative URL of the gateway root, `radio` is `{id, name, urlKey}`.
- **Radios page.** The gateway serves this same build at `/gateway/`. `main.tsx` renders `GatewayApp` there instead of `App`, and skips the service worker, the tile config fetch and the `__prefetch` calls, because no radio API exists behind that URL. `gateway/api.ts` is the client for `/gateway/api/radios`; it is separate from `api.ts` on purpose.
- **Switcher.** `HeaderRadioMenu` in `StatusBar` (outside `showControls`, so the Atlas strip has it too). Switching is a plain link to `../<url_key>/`; a radio without a key yet is listed but not a link.
- **Browser storage.** Shared by default. A key that holds one radio's data must go through `radioKey(KEY)` at every `getItem`/`setItem`/`removeItem`, and be listed in `PER_RADIO_LOCAL_KEYS` (or `PER_RADIO_SESSION_KEYS`) in `gateway/context.ts`; it is then stored as `r<id>:<key>`. Use the radio id, never the URL key: the key changes when the radio is swapped. `gateway/bootstrap.ts` (first import of `main.tsx`) copies radio 1's unprefixed values once.
- **Notification tags.** Tags are shared by every page of one origin. Page notifications wrap their tag in `radioTag(...)`; `public/sw.js` prefixes push tags with its registration scope and, with more than one radio, puts the radio name in front of the title (asked from the gateway, 2 s limit, never blocks the notification).
- **Event sounds.** `app_settings.sound_events` holds a switch and choice per event. `lib/soundEvents.ts` picks the one sound of a message (`useMentionSound`); `useEventSounds` runs battery low (`useBatterySound`: Node watch WS events and the health update's battery, no polling) and packet tick (`usePacketTick`, silent while the feed sound or soundscape plays). A new event sound goes through `useSoundPlayer`. Distress siren, soundscape and feed sounds are separate systems.
- **Unread across radios.** `gateway/unreads.ts` follows `/gateway/ws` (reconnecting) and holds the totals in a small store: `useRadioUnreads()` for the switcher badges, `getRadioUnreads()` outside React. `useOtherRadioAlerts(playAlertSound, enabled)` in `App` owns the connection (main window only, not the chat popup) and plays the DM or mention sound for another radio: only for keys the gateway let through that radio's own sound switches, not every alerted conversation is sound-muted there (`isStateKeySoundMutedOnRadio`, read from that radio's storage key), and no tab of that radio is open (`gateway/radioTabs.ts`, a BroadcastChannel shared by all radios). It uses this tab's sound choice and volume.
- **Cross-tab names are per radio.** `BroadcastChannel` names and `window.open` targets are shared by one origin, so the chat popup's window names and `popout/mainPresence.ts` go through `radioTag(...)`. Do the same for any new one unless it is meant to span radios.
- **API paths are relative.** `./api/...`, never `/api/...`: the app runs under `/r/<key>/` here and under any sub-path behind a reverse proxy. `src/test/noAbsoluteApiPaths.test.ts` fails on an absolute one.

## Installed app (PWA)

An installed app has no tab, no address bar and, on a phone, no reload control
(`overscroll-behavior: none` in `styles.css` switches pull-to-refresh off).
What the browser chrome would do is done in the app:

- **Unread badge**: `useAppBadge` (`hooks/useFaviconBadge.ts`) sets the Badging
  API badge to the figure of the tab title (`getFavoriteUnreadCount`), a dot
  without a figure when only the favicon would be badged, and clears it at
  zero and on unmount. A no-op where the API is missing; a refusal is ignored.
- **Reload**: Settings > About has a Reload app button (`utils/appReload.ts`).
- **Update prompt**: `useReloadAfterUpdate` remembers the first
  `health.app_info` (version + commit) and, when a later one differs, shows one
  toast that stays until answered, with a Reload action.
- **Manifest**: served by the backend (`app/web_manifest.py`), not a file in
  `public/`. It offers `standalone` and `fullscreen` only: the frontend has no
  drag region for the window controls overlay. `public/sw.js` has no `fetch`
  handler on purpose.

## Web Push Notifications

Web Push allows notifications even when the browser tab is closed. Requires HTTPS (self-signed OK).

- **Service worker**: `frontend/public/sw.js` handles `push` events (show notification) and `notificationclick` (focus/open tab, navigate via `url_hash`). Registered in `main.tsx` on secure contexts only.
- **`usePushSubscription` hook**: manages the full subscription lifecycle - subscribe (register SW → `PushManager.subscribe()` → POST to backend), unsubscribe, global push-conversation toggles, device listing, and deletion.
- **ChatHeader integration**: `BellRing` icon (amber when active) appears next to the existing desktop notification `Bell` on secure contexts. First click subscribes the browser and enables push for that conversation; subsequent clicks toggle the conversation on/off.
- **Settings > Local**: `PushDeviceManagement` component shows subscription status, lists all registered devices with test/delete buttons. Uses `usePushSubscription` hook directly.
- Auto-generates device labels from User-Agent (e.g., "Chrome on macOS").
- `PushSubscriptionInfo` type in `types.ts`; API methods in `api.ts`.

## New-Node Notifications

Browser notification only (no Web Push) for the WS `new_node` event (plan 28
item 1.5) - a public key never stored before, or a batched summary on a busy
mesh (see `app/AGENTS.md` "New-node notifications" for the backend
batching/warm-up).

- **`useNewNodeNotifications` hook**: local-only preference, off by default,
  same storage model as `useBrowserNotifications`' per-conversation toggle
  (`localStorage`, gated on the `Notification` permission, no server
  `app_settings` field). Stores `{ enabled, types }` under
  `meshcore_new_node_notifications_settings`; `types` is contact type codes
  (1=Client, 2=Repeater, 3=Room, 4=Sensor) to notify for, defaulting to all
  four once enabled.
- **Wiring**: `App.tsx` calls the hook once and threads `handleNewNodeEvent`
  into `useRealtimeAppState`'s `notifyNewNode`, which fires on every WS
  `new_node` event exactly like `notifyIncomingMessage` does for `message`.
  The backend always broadcasts truthfully regardless of any browser's
  preference; this hook does the per-browser filtering and notification
  construction.
- **Single vs batch**: a single-node payload (`batched: false`) shows the
  contact name/type and clicking deep-links to `#contact/<key>/<label>` (same
  pattern as `useBrowserNotifications`' message deep link). A batched payload
  (`batched: true`) sums only the counts for the browser's enabled types from
  `types` (a per-type breakdown) - if that sum is zero the notification is
  suppressed entirely; otherwise it shows a plural "N new nodes" summary and
  clicking clears the hash (opens the default view with the sidebar/contacts
  visible) rather than deep-linking to one contact.
- **Showing it**: this hook and `useBrowserNotifications` both call
  `showPageNotification` (`utils/pageNotification.ts`). `new Notification()`
  throws a TypeError in nearly all mobile browsers, so when it does the
  notification is shown through the registered service worker instead, and its
  click is handled by `notificationclick` in `public/sw.js` (`data.url_hash`).
  There a batch click only brings the app forward. Without a service worker
  (plain HTTP) nothing is shown and nothing is thrown.
- **Settings > Local**: a "New node notifications" group (`SettingsLocalSection.tsx`,
  reusing `contactTypeLabel` from `ContactInfoBody.tsx` for the four type
  checkboxes) sits next to the mention-sound group. Enabling requests the
  `Notification` permission the same way the per-conversation toggle does.

### Reach forecast (`reach/`)

- A map tool listed after Line of sight in the map's Tools menu (`MapControls` `toolToggles`, filled by `reach/useReachForecastTool.tsx`; mutually exclusive with Line of sight, node clicks go to the tool through `pickContact`). The panel `ReachForecastTool.tsx` is loaded with `lazy()` only when the tool is switched on; MapView holds only the hook call, the button and `{reachTool.panel}`.
- **It never transmits.** The forecast runs in the browser; its only network traffic is GET requests for DEM tiles through `los/elevation.ts` `loadDemTile` (same source setting as Line of sight: global or custom tiles; AHN settings fall back to the global tiles with a note) and, for the Netherlands buildings source, PDOK AHN WCS and 3D BAG WFS GETs through `los/ahn.ts` `loadAhnRaster` and `los/bag3d.ts` `fetchBuildingsAt` (no new raw-fetch file). The calibration section (below) only reads from this app's backend. Never add a radio call or a remote CLI read (for example a repeater's TX power) to this tool.
- Model (pure, tested): `linkBudget.ts` (S = -174 + 10 log10(BW) + 6 dB NF + SNR(SF); sources AN1200.22 Rev 2 and SX1261/2 Rev 1.2 Table 6-1, cited in the file; bands good >= 10, fair >= 5, weak >= 0 dB margin), `diffraction.ts` (ITU-R P.526-14 eq. 31 J(v) and the section 4.5.1 Bullington construction as a reference implementation, with the eq. 57 taper `bullingtonTaperDb`; the section 4.5.2 spherical-earth part is not used), `terrainGrid.ts` (one Web Mercator grid at the highest zoom up to 12 within 100 tiles, 49 on a narrow screen), `sweep.ts` (radial sweep, one sample per grid pixel, ground lowered by d^2/(2kR) from the site, which equals P.526's chord frame; 'preview' = dominant edge from the site, 'full' = P.526 per receiver with an upper convex hull for the beyond-horizon slope; `splatLosses` draws the radials into the grid).
- Compute: `runReach.ts` (`loadTerrain` at most 6 tile requests at once; `computeReach` with up to 4 `reach.worker.ts` workers, each with its own copy of the grid; abort terminates the workers and hands back no partial pass). `useReachForecast.ts` keys a run on site, radius, heights and frequency (500 ms debounce); `paint.ts` turns the stored path loss into band pixels, figures and the node list, so power, gains, losses, SF and bandwidth only repaint.
- Map: `useReachMapLayer.ts` (MapLibre image source and raster layer `rt-reach` under the app's node layers, re-added on `styledata` after a basemap switch; draggable DOM pin). Colours from the signal ramp of `getDataColors` (`bandColorsFromSignal`), alpha per band so they also differ in greyscale.
- Calibration (phase 3, `reach/calibration/`, read-only): `calibration.ts` (pure, tested in `test/reachCalibration.test.tsx`) compares the drawn path loss grid with measurements: the site's node is the contact or this radio within `SITE_MATCH_M` (5 m) of the site; its direct links with a measured RSSI (`GET /api/reach/measured-links`, last `CALIBRATION_DAYS` = 30 days) at the other end's position, and Wardrive receptions heard straight from it (`GET /api/wardrive-admin/map/points` with `sender` = 2-byte, 3-byte, 8-byte and full key, a bbox of the disc and the same 30-day window; relay ids shorter than 2 bytes are too ambiguous and left out; fixes worse than 100 m dropped), averaged per forecast cell. Error = forecast - measured (both directions use the panel's power, gains and heights); `summarize` gives count, packets, mean, sample spread and heard-but-out-of-reach, `enough` from `MIN_CALIBRATION_SAMPLES` (5). It is shown, never applied. `sensitivityWithFloor` puts the 24 h median of `GET /api/statistics/noise-floor` in place of the thermal floor where it is higher, only while the panel's checkbox is on (`useNoiseFloorOption`, off by default); that sensitivity then feeds the bands, figures and share card. `useReachCalibration.ts` holds the reads (a 404 from the Wardrive plugin reads as "no Wardrive data"), `ReachCalibrationSection.tsx` the section and `MeasuredLinkLine` (measured RSSI/SNR under a row of the known nodes list). `ReachForecastTool.tsx` only calls the two hooks, renders the section and the line.
- Studies: `studies.ts`, localStorage key `rtfm-reach-forecast-studies`, inputs only. Share card 7: `share/cards/reachForecast.ts` (model; Hide my position drops the box, the site and its name), `reachForecastRender.ts` (PNG only), `useReachForecastShare.ts`.
- Netherlands buildings (phase 2): `ahnGrid.ts` builds a grid at a fractional Web Mercator zoom (cell = max(2 m, radius / 1000), radius at most 5 km) from 512 px PDOK GetCoverage blocks cut in EPSG:3857 to exactly the grid cells with `INTERPOLATION=NEAREST` (the service default; AVERAGE would flatten roofs). `TerrainGrid.ground` (optional) carries the bare ground: `sweep.ts` reads obstacles from `elev` and receivers and the site base from `ground`. Site covered (`siteCovered`: surface at the pin at least `COVERED_MIN_M` = 2.5 m above the ground and above the antenna; only when `ground` is set): per radial the leading run of covered samples (surface 2.5 m or more above ground) is lowered to the ground. What is added instead depends on `SweepParams.siteCover`: `'building'` (and absent) gives every receiver `buildingEntry.ts` `buildingEntryLossDb` (ITU-R P.2109-2 median, traditional building, horizontal path, 14.2 dB at 869 MHz); `'trees'` gives `vegetation.ts` `vegetationLossDb` (ITU-R P.833-10 eq. 1 with Table 1, 0.163 dB/m and at most 25.3 dB at 869 MHz) over the length of that run, no entry loss. `siteCover.ts` decides: `useReachForecast` calls `resolveSiteCover` only for a covered site, after the grid is in; it reads `buildingsNearSite` (one `fetchBuildingsAt` GET for the 10 m square round the site, 8 s limit, kept per position at six decimals for the life of the page, a failure is not kept), which the rooftop pick shares. 'building' = a footprint within one grid cell (2 to 5 m; `sampleGrid` blends the pin's height from samples up to a cell away) whose `b3_h_max` is above the antenna; else 'trees' (also a structure 3D BAG does not have); no answer = 'unchecked', computed as 'building'. The covered run does not end where trees touch a house. Receivers under a roof are deliberately not given an entry loss (tried: it lowered every result, e.g. Houten 99.9 to 99.2 %, because Bullington's own-roof term was already small). `ReachResult.siteCover` drives the panel line (`reach_site_indoors`, `reach_site_trees`, `reach_site_unchecked` with a Try again button); `BAG3D_CREDIT` joins the source credit when 3D BAG answered. Opt-in real-site harness: `test/reachSiteHarness.test.ts` with `test/helpers/reachHarnessData.ts` (skipped unless `REACH_HARNESS_DIR` is set; downloads AHN blocks, terrain tiles and 3D BAG answers there once, never commit them). Water gets the terrain tiles (`loadFallback`), holes under buildings the surrounding ground (`fillHoles`); under 10 % AHN data in the disc is `AhnUnavailableError('coverage')`. `ReachInputs.terrain` is `'tiles' | 'ahn'` (absent = tiles) and is part of the sweep key.
- Rooftop: `rooftop.ts` (3D BAG building whose footprint holds the site, from `siteCover.ts` `buildingsNearSite`, else AHN surface, minus AHN ground) and `ReachRooftop.tsx` (roof + mast sets `txHeightM`).
- Compare: `compare.ts` (pure: `comparePlan` union grid at most 2000 cells a side, `marginOn`, `bestOf`, `differenceCategories`, category codes) and `useReachCompare.ts` (up to 3 kept results in memory with their budget at keep time; `shown` is a category grid the panel paints instead of the current forecast) with `ReachCompareSection.tsx`.
- Export and share: `exportBands.ts` traces a category grid along cell edges (right turn at diagonal corners, outer rings counter-clockwise per RFC 7946, holes grouped by containment, grids thinned to 1000 cells a side) into GeoJSON and KML; `shareParams.ts` encodes the inputs as `reach=1,lat,lon,...` (key listed in `map/mapUrlState.ts` `NODE_MAP_URL_KEYS`, so the map drops it once read; `useReachForecastTool` reads it on mount and opens the tool when `mapReady`) and as JSON (`type: rtfm-ev-reach-forecast`, no site name). UI in `ReachExportSection.tsx`. `useReachForecastTool.openAt` backs the node popup's "Reach forecast from here" (MapView passes it through `reachOpenRef`).

## Styling

UI styling is mostly utility-class driven (Tailwind-style classes in JSX) plus shared globals in `index.css` and `styles.css`.

**Tailwind 4 layout of the stylesheets.** `index.css` holds `@import 'tailwindcss'`, the `@theme` tokens and a set of rules that keep Tailwind 3 behaviour, each commented in place: the universal reset in `@layer base` (after the utilities it would cancel `space-*`, which has zero specificity in Tailwind 4), `space-x-*`/`space-y-*` restored to start-margin at class specificity, `hover:` on plain `:hover`, `cursor: pointer` on buttons, absolute line-heights for the text sizes, and Tailwind 3's sRGB values for the default-palette shades still in use (only by the listed colour exceptions; new code uses the colour tokens, see "Colour tokens"). `main.tsx` imports `index.css` and then `app-layers.css`, which pulls `themes.css`, the three `themes-mceu*.css` files, `styles.css` and `popout/popout.css` (in that order) into the `utilities` cascade layer; do not import those directly, because unlayered CSS beats every Tailwind utility regardless of specificity. `tailwindcss-animate` is loaded with `@plugin`. When adding a string that looks like a utility name but is not a class (`'shadow'`, `'outline'`, `'blur'`, `'ring'`), remember that Tailwind's upgrade tooling rewrites such words.
Do not rely on old class-only layout assumptions.

### Dialogs and confirms

- **Never use the browser's `confirm()`** (ESLint fails on it). In a component or hook: `const confirm = useConfirm();` from `components/ui/confirm-dialog`, then `if (!(await confirm({ description: t('...'), destructive: true }))) return;`. Options: `title` (default "Are you sure?"), `description` (string or node), `confirmLabel` (default "Confirm"; deletes pass `t('common_delete')`), `cancelLabel`, `destructive` (red button, focus starts on Cancel; otherwise focus starts on the confirm button). Escape and a click outside answer no. `<ConfirmDialog open onConfirm onCancel>` is the declarative form.
- `ConfirmProvider` is mounted once per React root (`main.tsx`, `wardrive/main.tsx`). Calling `confirm()` without it logs an error and rejects. Only one question is open at a time; a second call resolves false.
- The page keeps running while the question is open, unlike with the browser box. Read state that can change in the meantime from a ref after the `await` (see `handleDeleteGroup` in `sidebar/useSidebarContactGroups.ts`), and when the trigger is a menu item that unmounts, focus the menu button first so focus has somewhere to return to.
- Tests that only need the answer: `vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));` then `confirmMock.mockReset().mockResolvedValue(true)`.
- **Dialog width** comes from `<DialogContent size="...">`, not from width classes: `sm` 28rem, `md` 32rem (default), `lg` 36rem, `xl` 45rem, `2xl` 60rem, `full` 96vw up to 82rem. Each is a cap; on a phone the dialog is as wide as the screen.
- Footer order: Cancel first, the action last (`DialogFooter` puts the action on top on phones).

### Sidebar rail, tablet default and phone switcher

- Rail state: `remoteterm-sidebar-rail-collapsed` in localStorage holds the user's explicit choice (`'true'` / `'false'`); `loadRailPreference()` in `utils/sidebarLayout.ts` returns `null` when it is missing. Without a choice `Sidebar` uses `useIsSidebarAutoRail()` (`SIDEBAR_AUTO_RAIL_QUERY`, max-width 1099.98 px, in `map/controls/breakpoints.ts`): tablets (768-1099 px, where the fixed sidebar is shown) start as the rail, wider screens expanded. Reset to defaults removes the key, so the width decides again.
- The collapse/expand button is at the top of the sidebar (in the header row when expanded, its own row when collapsed, below the Atlas `shellHead`). `[` toggles it (`utils/sidebarShortcut.ts`, `aria-keyshortcuts="["`); only the fixed sidebar listens, and not below `SIDEBAR_DRAWER_QUERY` (767.98 px).
- Tools in the rail: `utils/railToolsPreference.ts` (localStorage `rtfm-sidebar-rail-tools`, `groups` default or `tools`, per browser; Settings > Appearance and accessibility, block `collapsed-sidebar`, `settings/CollapsedSidebarSettings.tsx`). `groups` renders `components/sidebar/RailToolGroups.tsx`: one `DropdownMenu` per group, the panel in a portal to `<body>` because the rail clips its content and the iOS theme's glass cards make the sidebar a containing block for `fixed`. It is a memo boundary (its groups are memoised in `Sidebar`), so unread counts do not redraw it. A group with one visible tool is a plain button with that tool's icon and name. The group is marked when the open page's type belongs to one of its visible tools (one dashboard counts for Dashboards). Tool rows have no unread counts; the only state that rolls up is a running Channel Finder (a dot and the accessible name). The group icons keep their height while the chats shrink first. `tools` is the old list (`ToolIcons` in `sidebar/ToolRows.tsx`).
- In the rail, `components/sidebar/RailConversations.tsx` lists favourites, then recent conversations (`buildQuickConversations` in `utils/quickConversations.ts`, capped at 12 + 8) below the tools, but not while the chat list column carries the chats (`chatsInColumn`: both column modes from 1100 px), on any page. Tools and chats each scroll on their own (`flex-[0_1_auto] min-h-20`). The name label is a `fixed` element in a portal, so the rail's `overflow-hidden` does not clip it.
- Phones: `QuickSwitchButton` (`md:hidden`) is passed by `AppShell` to `ConversationPane` as `chatHeaderLeading`, which `ChatHeader` renders before the avatar. It opens `QuickSwitcherSheet` (bottom sheet, state in `AppShell`); "All chats" closes it and opens the drawer (Chats tab under Atlas).
- Below `md` (`useIsSidebarDrawer`) `ChatHeader` keeps only the bell, the favorite star and a "More actions" button. Every other button is `createPortal`ed into the menu through `overflow(...)`, so a new header button goes inside `overflow(...)` unless it must stay in the row. Menu rows are the same elements, labelled by CSS from their `aria-label` (`.chat-header-menu` in `index.css`). Buddy anchors on those buttons are not in the DOM while the menu is closed.
- Touch hit areas (40px, same glyph size) use `pointer-coarse:` variants and `.chat-header-actions` in `index.css`; mouse layouts are unchanged. A wide table in a sideways scroll box gets `table-scroll-cue` for the edge shadow on phone widths. For 44 px targets put `touch-controls` on a toolbar or filter row (every button, select, input and checkbox label in it) and `touch-checkbox` on a lone `Checkbox` (the box keeps its size); both only apply under `pointer: coarse`.
- On a narrow touch screen a message shows only Reply; the other actions (`.msg-actions-below`) appear while the message has focus, which a tap gives it (`.msg-tap-row` in `index.css`).
- The sidebar scrolls the open page's row into view when it is off screen (`hooks/useRevealActiveRow.ts`).
- Not observable in jsdom: the real widths, the scroll split in the rail and the label position. Check those in a browser.

### Chat list column (`components/chatlist/`)

- Setting "Chat list" (Settings > Appearance and accessibility, block `chat-list`, `settings/ChatListSettings.tsx`): `utils/chatListPreference.ts`, localStorage `rtfm-chat-list-mode` (`column`, `column-chats`, `sidebar`; missing or anything else reads as `column`). A new browser gets `column-chats` stored on its very first load by `buddy/buddyTourBoot.ts`, so a missing key means a browser from before that default. The choice is per browser, like the rail and the theme. The same file keeps the column's fold state, filter pill and sort (`rtfm-chat-list-collapsed`, `-filter`, `-sort`) and the chat that was open last (`rtfm-chat-list-last-chat`, per radio).
- `AppShell` renders `ChatListColumn` as a sibling between the desktop sidebar and `<main>` when the mode is not `sidebar` and the screen matches `CHAT_LIST_COLUMN_QUERY` (min-width 1100 px, `map/controls/breakpoints.ts`). In `column` mode it is unmounted while settings are open. `<main>` is not moved or wrapped, so switching the setting or crossing the width keeps the open conversation. The desktop `Sidebar` then gets `sectionFilter="tools"` (navigation only, same as the Atlas phone More drawer) and `chatsInColumn` (Customize hides Section order and Favorites order with a note). The rail then shows no chat avatars. The drawer, the phone layouts and Atlas phones are unchanged; Atlas desktop gets the column like classic.
- `column-chats` ("only with chats"): the column shows while the open page is `channel`, `contact` or `contact-info` (or none yet, during load). Anywhere else, settings included, it is parked, not unmounted: its wrapper is `invisible w-0` and `inert`, so search, scroll position, filter and fold survive. Do not switch this to `display: none` or unmounting. The desktop `Sidebar` gets `onOpenChats` only in this mode and then renders the "Chats" entry (expanded and rail) with the unread total (muted channels and blocked contacts left out), red for a mention or an unread DM like the rows; it carries the unread marks there, because the rail shows no avatars; `resolveChatToOpen` picks the last open chat, else the first of the list.
- Data: rows come from the Sidebar's props (`buildChatListEntries`, `sortChatListEntries`, filters and pills in `utils/chatListRows.ts`): every channel and every non-blocked contact; favorites first, then newest message, then message-less contacts by last heard (or by name). Previews come from `GET /read-state/previews` through `stores/conversationPreviewStore.ts` (loaded when the first column mounts, nothing while none is). Live: the `message` event of `utils/messageEvents.ts` (now with `hidden` for the hop, SF, malformed, name, spam, bot and remote-CLI filters; muted is not hidden). Deletions, spam flags, filter changes and reconnects all refetch unread counts, and `useUnreadCounts.fetchUnreads` calls `requestConversationPreviewRefresh()` (debounced) after each. A fetch that answers after a newer live message keeps the live one.
- Preview text (`utils/chatPreviewText.ts`): the channel "Sender: " prefix comes off, own messages read "You:", a DM names nobody (a room post names its author), `plainMessageText` plus `@[Name]` as `@Name` on one line, reactions, GIFs and location markers summarised. Times: now / minutes / hours, weekday within a week, then a date through `formatDateTime` (date format setting). `hooks/useMinuteNow.ts` ticks once a minute while rows are mounted.
- The list is virtualised (`@tanstack/react-virtual`, measured rows) and is one tab stop: arrows, Home/End, PageUp/PageDown move focus (by key, `focusKey`), Enter or a click opens. Down from the search box enters the list.
- Buddy tour: the `conversations` stop points at `BUDDY_ANCHORS.chatList` first (text variant `column`), then `BUDDY_ANCHORS.chatsEntry` (variant `chats`) while the column is parked: `findAnchorElement` skips anything inside `[inert]`.
- Not observable in jsdom: the real widths, the virtualised scroll and the horizontal pill scroll. Tests mock the virtualizer (`chatListColumn.test.tsx`, `chatListLayout.test.tsx`, `appRenderBoundaries.test.tsx`).

### MCEU theme files

The rules for `mceu-light` and `mceu-dark` live in three files, loaded by `app-layers.css` right after `themes.css` and in this order: `themes-mceu.css` (tokens, type, shared controls, page heads, cards, chat), `themes-mceu-shell.css` (sidebar, top bar, phone bar, drawer) and `themes-mceu-map.css` (map controls, cards, sheets, popups). Every selector in them starts from `[data-theme^='mceu-']` or one of the two ids, so no other theme changes. A new theme file goes into `app-layers.css` and into `THEME_FILES` in `scripts/colour_tokens.py`, or that check does not see its rules. `test/mceuStylesheets.test.ts` guards the order, the scoping and the contrast of accent and captions.

- The look follows `web/css/atlas.css` of the EU MeshCore Analyzer, but the accent is the one its live site shows: `#11a3ee` in dark, `#0d76ab` in light (one step darker than live, so it reaches 4.5:1 as text on the ground).
- Text on an accent tint is `--mceu-accent-ink`; the plain accent falls to about 4:1 there in the light theme. One rule does this for `text-primary` with a `bg-primary/..` class on the same element, and for `text-info` with `bg-info/..`. When the tint sits on a parent, use the token yourself.
- Corners: `--radius` is 0.625rem, so `rounded-lg` / `-md` / `-sm` are 10 / 8 / 6 px. Cards, dialogs, popovers with `rounded-lg` and message cards are 12 px, sidebar rows 8 px. Plain `rounded` is a fixed 4 px and does not follow the token.
- Up to 768 px wide `--text-micro` and `--text-tiny` are 0.75rem, so no text token is under 12 px on a phone at the default font size.
- The analyzer's desktop site is drawn at 80 % page zoom. We do not copy the zoom, so multiply its desktop pixel values by 0.8.

### Theme-driven layout (Atlas shell)

A theme can ask for another app shell with `layout` on its `THEMES` entry (`utils/theme.ts`). Only `'atlas'` exists, set on `mceu-light` and `mceu-dark`; every other theme is `'classic'`. Read it with `useThemeLayout()` (or `getThemeLayout()` outside React), never by matching theme ids.

`AppShell` is the only place that branches on it: `atlasShell` on desktop (`layout === 'atlas' && !useIsMobile()`) and `atlasPhone` on phones.

Desktop:

- The sidebar gets `shellHead` / `shellFoot` render props (`components/shell/AtlasSidebar.tsx`): brand plus a "Search anything" button that opens the command palette (`utils/commandPalette.ts` `openCommandPalette()`), and rows for Settings / Back to Chat, chat window, language and theme. Both take `rail` for the collapsed sidebar. The settings nav in `AppShell` renders the same head and foot.
- `StatusBar variant="topbar"` renders inside `<main>` and shows radio state only (sparkline, status pill, battery, node name, reconnect).
- `<main>` itself is never moved or wrapped, so switching theme or crossing the breakpoint does not remount the conversation pane. Keep it that way.
- The theme dialog's open state lives in `AppShell` (`ThemeSettingsDialog`), because picking a theme with another layout unmounts whichever control opened it.
- `ThemeSettingsDialog` sections (theme, CRT, accessibility, buddy) are collapsible and start collapsed; the open ones are stored per browser in `remoteterm-theme-dialog-open` (`utils/themeDialogSections.ts`). A section's body only mounts while open. The buddy section is only listed once `isBuddyAvailable()`.

Phones:

- `StatusBar variant="phonebar"` keeps the brand and radio state and drops the menu button and the app controls.
- `components/shell/AtlasTabBar.tsx` sits at the bottom: Chats, Map, My Node, More. Chats and More open the existing left drawer with `Sidebar sectionFilter="chats"` or `"tools"`; the More half ends in `AtlasSidebarFoot`. Map and My Node select their page.
- The drawer always renders the conversation sidebar there, also while settings are open.

Chat rows: `AppShell` wraps `ConversationPane` in `MessageLayoutProvider value="cards"` under the Atlas layout (desktop and phone). `MessageList` then renders each message as a full-width card with its own header and a chip row (`HopCountBadge variant="chip"`, the scope badges, the delivery mark). The pieces of a row (`body`, `renderMeta`, `outgoingStatus`, `preview`, `rowActions`) are shared by all three layouts; a layout only decides where they go. The chat popup has its own provider and never gets cards.

Page heads and panels are CSS only (`themes-mceu.css`, the two "MCEU: page head" and "MCEU: panels are cards" blocks). They match the classes `PageHeader` renders (see Page scaffold below): a `border-b border-border px-4` bar holding an `h2.text-base.font-semibold` title, and bordered rounded boxes inside `<main>` without a background utility or with `bg-background`. A new page built on `PageHeader` gets the look; a page that names its title or tiles differently does not, and nothing fails when that happens.

`selectLeavingSettings` in `AppShell` (the tab bar, the phone drawer and the desktop buddy use it) waits for the history step that closing settings triggers before it selects: the conversation router re-selects the entry that step lands on, and an immediate select loses to it.

Not observable in jsdom: the real column layout, the upward language menu, the rail, the drawer and the history race above. Check those in a browser.

### Page scaffold (`components/ui/page.tsx`, `PageTabs` in `components/ui/tabs.tsx`)

Every full-page view (anything `ConversationPane` opens that is not a chat) is built from these. A new page must use them; do not retype a header bar or a tab strip.

- `PageShell`: the root, `flex h-full min-h-0 flex-col`. Pass `className` only for a real need (Trace scrolls as a whole below `lg`).
- `PageHeader`: `icon` (the page's sidebar icon, rendered `h-4 w-4`), `title` (the page's only `h2`), `subtitle` (one `text-xs` line; `subtitleHiddenOnMobile` hides it below md), `titleAddon` (a count or status chip after the title), `actions` (buttons at the end of the row; they wrap to their own line when the title and subtitle do not fit beside them), `tabs` (a `PageTabs`, on its own row), `children` (extra rows such as a time range or filters). Sub-pages pass `onBack` and `backLabel` instead of an icon: one arrow button, 40 px on touch. It keeps the classes the MCEU theme matches on; do not rename them.
- `PageBody`: the area under the header; scrolls and pads `p-4` by default. `padded={false}` for content that draws to the edges (lists, tables with their own padding, maps), `scroll={false}` when the content scrolls itself (map, deck columns, Mesh Trends live panel).
- `PageTabs`: the page-level tab strip, built on Radix Tabs (`role="tablist"`/`tab`, arrow keys and Home/End move and select, a plain click selects too). Give it `value`, `onValueChange`, `items` (`{ value, label, badge? }`) and an `aria-label`. From md up the tabs wrap; below md they are one strip that scrolls sideways and keeps the active tab in view, with `pointer-coarse:min-h-10` touch targets. The page renders the open tab's content itself. Tests select a tab with `getByRole('tab', { name })`.
- The default `TabsList`/`TabsTrigger` look is for tabs inside dialogs (New message, Temporary radio settings, Import a dashboard, Channel Import / Export, the Visualizer's phone pane switch). Radix selects on mousedown and keys; add `onClick` that selects too when a plain click must work (see `ImportDashboardDialog`). Sub-navigation inside a settings section uses `PageTabs` (OpenHop rows and its Plugins pane).
- "Pick one of N" inside a panel (Count/Share, a width, a type filter, a time window) is not a tab: use `SegmentedControl` (see Form controls).
- On phones the shell puts "Switch chat" before the title of every page without `onBack` (`PageLeadingContext`, `components/ui/page-leading.ts`, provided by `AppShell`).
- Not converted on purpose: chats and contact/repeater views (`ChatHeader`, `ContactInfoView`, `RepeaterDashboard`, own header with avatar and conversation actions), the chat popup, Settings (own navigation), and the Wardrive tab bodies (they sit inside the Wardrive page).

### Form controls

New code uses the shared components in `components/ui/`, not raw elements. ESLint (`no-restricted-syntax` in `eslint.config.js`) fails on a raw `<select>`, `<textarea>`, `<input type="checkbox">`, `<button>` or `<table>`, and on a hand-built `role="menu"` or `role="dialog"`, outside `components/ui/` and the exception lists in `eslint.config.js`. Raw checkboxes and raw buttons are allowed only in files listed in `frontend/shared-controls.json` (`checkboxExceptions`, empty today, and `buttonExceptions`; path relative to `frontend/` with the reason). `eslint.config.js` builds one block per excepted file, so a file on two lists (a hand-built menu that also keeps raw buttons) keeps every other rule.

- `Select` (`ui/select.tsx`): a styled **native** select, so phones keep their own picker and handlers read `e.target.value`. `fieldSize` is `default` (h-10, like `Input`), `lg` (h-11), `sm` (h-9) or `xs` (h-8, dense tables and toolbars). It is `w-full`; pass `className="w-auto"` for an inline one. The prop is not called `size` because that is a native attribute.
- `Textarea` (`ui/textarea.tsx`): `fieldSize` is `default`, `sm` or `xs`; height comes from `rows`.
- `Switch` (`ui/switch.tsx`): `role="switch"` with `checked` and `onCheckedChange`. Name it with a `<label>` or `aria-label`.
- `Checkbox` (`ui/checkbox.tsx`): a native `<input type="checkbox">` drawn as a themed box (border and fill in `--primary`, or `tone="destructive"`). Default 16px, `size="sm"` 14px for dense lists (and for anything that was the browser's 13px box). It takes `checked` (`true`, `false` or `'indeterminate'`), `onCheckedChange(checked: boolean)` and the native `onChange` (the event, for shift-click and the like); both fire. It works inside a `<label>` and with `htmlFor`. `className` and `style` go on the wrapper `span` (margins, alignment); every other prop goes on the input. Tests: `getByRole('checkbox')`, `toBeChecked()`, `fireEvent.click`; `closest('span')` now finds the wrapper (`data-slot="checkbox"`), so look for `span:not([data-slot="checkbox"])` for the row around it.
- `Input` (`ui/input.tsx`): `fieldSize` is `default` (h-10), `sm` (h-9) or `xs` (h-8 px-2 text-xs), the same heights as `Select`.
- `Button` (`ui/button.tsx`): sizes `default` (h-10), `sm` (h-9), `xs` (h-7 px-2 text-xs, dense toolbars and table rows, what the `h-7` overrides used), `2xs` (h-6 px-2 text-xs, normal weight: a compact text action in a pane or table row), `inline` (no height or padding, the surrounding font size and weight), `lg`, `icon` (40px), `icon-sm` (24px square, for a 14-16px icon) and `icon-xs` (20px square, for a 12-16px icon in a dense row). Variants `default`, `destructive`, `outline`, `secondary`, `ghost`, and `link` (primary colour, underline on hover). Font size and weight live in the sizes, not the base, so `inline` inherits them. A className wins over the variant (tailwind-merge): `border-border`, a text colour or `bg-transparent` next to `variant="outline"` keep the old look. The base has `disabled:pointer-events-none disabled:opacity-50`. An icon-only button (an icon or a glyph such as × or «) needs an `aria-label` (or `title`) through `t()`.
- Which button when:
  - text inside a sentence, a table cell or a meta line that opens or does something: `<Button variant="link" size="inline">` (keep a colour class such as `text-destructive` or `text-muted-foreground` when it is not primary; `text-current` keeps an inherited colour);
  - a compact text action in a pane, card or table row: `size="2xs"` (24px); a toolbar or form row: `xs` (28px) or `sm`; filled `default`/`destructive`, bordered `outline`, bare `ghost`;
  - an icon-only action: `variant="ghost" size="icon-xs"` (20px) or `icon-sm` (24px), with an `aria-label`;
  - an on/off chip, a filter pill or a time window in a row of separate chips: `ToggleChip`; "pick one of N" on one track: `SegmentedControl`;
  - list rows, map and Wardrive controls, swatches, tiles, and menu, tab or radio items keep their own `<button>` (and their file goes on `buttonExceptions` with the reason).
- `ToggleChip` (`ui/toggle-chip.tsx`): one on/off chip. `pressed` (rendered as `aria-pressed`), the caller's `onClick`, `type` defaults to `button`. 22px (`h-5.5 px-2 text-xs`), a border in both states and normal weight, so on and off are the same size (no bold when on: a chip must not change width when toggled); on is `bg-primary`, off is `bg-background` with muted text. `className` adds layout (the time range picker passes its `::after` touch area). Tests: `getByRole('button', { name })` and `aria-pressed`.
- `SegmentedControl` (`ui/segmented.tsx`): "pick one of N" inside a panel. `value`, `onValueChange`, `options` (`{ value, label, badge?, title?, disabled? }`), `aria-label`, `size` `xs` (10px text, chart and table toggles) or `sm` (12px, the PageTabs look). A `role="group"` of `aria-pressed` buttons on a `bg-muted p-0.5` track, the active one `bg-primary`; Left/Right, Home and End move focus. It is `w-fit flex-wrap`; pass `className="flex-nowrap"` to keep one row. Values are strings (convert numbers). `SegmentedPills` in the same file is the sidebar's wrapping filter (radio group with counts and unread dots).

**Focus.** One keyboard focus style for the whole app: `:focus-visible` in `src/index.css` (base layer) draws a 2px outline in `--ring`, 2px off the element. Do not add `focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring` to new elements; it only repeats that rule. An element that needs another look (inset rows, `ring-offset` like `Button`, the CRT and Windows 95 theme rules) keeps its own classes, which win over the base layer.

**Codemod.** `python scripts/shared_controls.py` (from the repo root) moves raw checkboxes to `Checkbox`, `Button size="sm" className="h-7 ..."` to `size="xs"`, raw icon-only buttons with an accessible name to `Button variant="ghost" size="icon-xs"` or `"icon-sm"`, `aria-pressed` chips styled on state (`px-2`, `py-0.5`/`py-1`, `text-xs`) to `ToggleChip`, text links to `Button variant="link" size="inline"`, and bordered or filled text buttons to `Button` at `2xs`/`xs`/`sm`/default when their rendered height is within 2px of it; it strips the duplicate focus-ring triple; then prettier on the changed files. Anything further off (a 20px or 32px button, an inherited or 10-11px font) is left raw. `--dry-run` lists changes, `--report` also lists the buttons moved by up to 2px and those left with the reason, `--only checkbox|button-xs|icon-button|chip|link|text-button|focus` runs one rewrite, `--check` lists raw checkboxes and raw buttons outside the exceptions and exception entries without a raw button (exit 1), `--stats` counts the patterns, `--classify-buttons [CLASS]` counts raw `<button>` per kind (and lists one kind). It is idempotent and keeps line endings. After merging a branch that moved code between files, run it again, then `--check`: a raw button that moved to a new file needs converting or a `buttonExceptions` entry for that file.

Set `aria-invalid` for the red invalid frame. Theme CSS that targets bare `select` and `textarea` applies to these components too.

- `StatTile` (`ui/stat-tile.tsx`): a figure with an uppercase caption and an optional line under it, in the Mesh Health look. `meshHealthShared.tsx` re-exports it for the Mesh Health panels. The My Node, Live stats, Performance, Antenna test, Spam Guard and OpenHop tiles have other classes and keep their own.
- `Badge` (`ui/badge.tsx`): a small chip (`inline-block rounded px-1.5 py-0.5 text-micro font-medium`); pass the tone (background and text colour) as `className`. Used by `LoopKindChip` and `ScopeStatusChip`.

### Menus and popovers (`ui/dropdown-menu.tsx`, `ui/popover.tsx`, `hooks/useDismiss.ts`)

- **DropdownMenu** for a list of actions or choices under a button: `DropdownMenu` (wrapper, `relative` by default; `open`/`onOpenChange` or uncontrolled), `DropdownMenuTrigger` (`asChild` keeps your own button), `DropdownMenuContent` (placement classes from the caller, e.g. `right-0 mt-1 w-48`), `DropdownMenuItem` (`role` `menuitem`, `menuitemradio` or `menuitemcheckbox`; `asChild` for a link; `keepOpen`), `DropdownMenuSeparator`, `DropdownMenuLabel`. Keys: arrows, Home, End; Enter, Space or ArrowDown on the trigger opens it on the first item, ArrowUp on the last; Escape closes and returns focus to the trigger; Tab and a press outside close it. A chosen item closes the menu and returns focus.
- **Popover** for a panel of controls (checkboxes, a slider, a form): same parts (`Popover`, `PopoverTrigger`, `PopoverContent`, `usePopoverClose`), `role="dialog"` (give it an `aria-label`), non-modal, no arrow-key handling.
- Both draw the panel in place, not in a portal, so it stacks like the hand-built panels did, and shift sideways to stay 8px inside the screen on a phone. `outsideEvents={['mousedown', 'touchstart']}` for panels that also closed on a touch.
- **`useDismiss({ enabled, inside, onDismiss, escape, outside, outsideEvents, skipHandledEscape })`** closes any other overlay on Escape or a press outside the `inside` elements. Its listeners are on `document` in the bubble phase like the copies it replaced, so the Escape order is unchanged: a Radix dialog (capture phase) closes first, a panel that stops Escape on itself (buddy tour) keeps the layers below open, and two open document-level layers both close on one Escape (`test/uiOverlay.test.tsx`). `skipHandledEscape` ignores an Escape that a layer above already handled (`defaultPrevented`, as Radix dialogs do), for a layer that should stay open under a dialog.
- The Node Map's desktop panel (a `FloatingPanel` in `map/controls/MapControls.tsx`) uses `useDismiss` for Escape only (`outside: false`, `skipHandledEscape`) and closes on MapLibre's `click` on the map instead of a document press: that event does not fire after a pan or for presses on popups, the playback bar or the Line of sight panel, so those leave the panel open. Focus moves into the panel when it opens and back to its rail button on Escape or close.
- Kept hand-built (ESLint exceptions in `eslint.config.js`): `BuddyMenu` (placed next to the floating buddy, own recap view; uses `useDismiss` and `moveMenuFocus` from `ui/overlay.tsx`), and the non-modal `role="dialog"` panels `BuddyTourOffer`, `BuddyTourRunner`, `wardrive/coverage/Cards.tsx`, `wardrive/coverage/Intro.tsx`. The chat header overflow (a portal target for the header's own buttons), its location and notification panels and the chat filter panel stay hand-built on `useDismiss`; the bookmark note popover in `MessageRowActions` keeps its own Escape (an outside press must not drop the typed note).

### Map controls (`map/controls/`, pieces in `components/ui/`)

- Layout (`MapControls`, `variant="full"` from MapView via `MapSurface controlsVariant`): desktop has the `MapSearchBox` and the active-filter `FilterChip`s at the top left, a rail of four `MapControlButton`s (Layers, Filters with a count badge, Map settings, Tools as a `DropdownMenu` in `MapToolsMenu`) and the docked legend at the bottom left of the same column, and `MapNavGroup` (zoom, compass = `resetNorthPitch`, 3D view, Home) at the top right. The column has `top-3 bottom-3`, so the rail (a `grid-flow-col` grid with `auto-fit` rows) wraps into a second column on a short map. Compact (`COMPACT_MAP_QUERY`: below 768 px or a coarse pointer) shows a top row (search as a button, chips scrolling sideways, Tools), the navigation group without zoom (pinch), and a bottom bar that opens each panel in a `BottomSheet`; `MapSurface` sets `data-map-bottom-bar` so `maplibreTheme.css` lifts the attribution above the bar, and MapView moves the playback bar to `bottom-14`. Small maps (`variant="embed"`, the default) get only the buttons their `fabs` ask for; `MiniMap` asks for none (decision D4).
- Content: MapView passes `extraLayers` (`MapLayerRow`: switch, hint behind (i), live status, settings shown while on), `filterSections` (`MapFilterSection`: title, `chipLabel`, `active`, `onReset`, body; `layer` makes it a chip only, whose control lives in that layer's settings, as Links' own time window does) and `extraSettings` from `buildMapPanelContent`; MapControls adds its own (basemap, labels, links, telemetry, node and line styles, 3D buildings). Order: `LAYER_ORDER` / `SETTINGS_ORDER` in `mapPanelTypes.ts`. A filter counts as active when it hides something compared with its default; "Time window: All" and the default window do not count. One time window (`sinceId`, key `remoteterm-map-since`) drives nodes, shared locations, beacons, trackers, relay signal and, unless Links' own window is set (`remoteterm-map-link-age-*`, shown as the `link-age` chip), links; guessed locations keep their fixed 24 h and say so in their row.
- 3D: the 3D view button is the tilt (`remoteterm-map-tilt-3d`); `remoteterm-map-buildings` is the "3D buildings in 3D view" preference, so buildings are drawn only while both are on (`buildingsDrawn` in MapView, also for the antenna masts).
- Legend: `MapLegend` takes `layers` (which layers are on) and adds rows only for those, with colours exported by the layer modules. `remoteterm-map-legend-pinned` now means "legend open"; `remoteterm-map-legend-pos` is removed by `dropRetiredMapKeys()` (`mapViewSettings.ts`, `RETIRED_MAP_KEYS`) when the map opens.
- Address (`map/mapUrlState.ts`, decision D8): the query string beside `#map` holds `at=lat,lon,zoom[,bearing,pitch]`, `base`, `since` (+ `sfrom`/`sto` for custom), `hide` (role names) and, only in a **Copy map link** link, `layers` (short codes in `LAYER_CODES`). MapView reads it once (`parseMapUrlState`), passes the values as load-only overrides (`usePersistedMapSetting`'s 4th argument, `MapSurface initialBasemapId`, held save effects) so they are not saved until changed, rewrites the address with `replaceState` on `moveend` and on each change (dropping `layers`), and clears its keys on unmount. The names never clash with Wardrive's keys (`wardrive/coverage/urlState.ts`). A link's view wins over a focus key's position and the home view.
- Base map (decision D4): `AUTO_BASEMAP_ID` (`'auto'`, the default when nothing is saved) resolves by theme in `resolveBasemapId` (Nova dark / OFM Positron); `getSavedBasemap()` gives the drawn entry for tone checks outside a map. Only a pick in the Layers panel saves `remoteterm-map-layer` (`MapSurface.selectBasemap`), so small maps never write it.
- Wardrive coverage map: `MapNavGroup` (with `resetNorth` for its north-only compass) and a `MapControlButton` for Node positions replace its own rail; `CoverageMapGL` hands the map out through `onMap`.
- Shared pieces: `ui/map-control.tsx` (`MapControlButton`: `md` 40 px round or `sm` 32 px cell, `pressed` for toggles, `expanded`/`controls` for panel triggers, `badge`, `dimmed`; `MapControlGroup`: labelled group, `attached` or `spaced`), `ui/floating-panel.tsx` (non-modal `role="dialog"` named by its title, close button, body scrolls inside the height the caller gives), `ui/bottom-sheet.tsx` (non-modal Radix dialog, snap `half`/`full` by handle press or drag, a press outside keeps it open), `ui/slider.tsx` (labelled range with its value), `ui/setting-row.tsx` (Switch + label + (i) hint + status line + settings chevron, 44 px rows on touch), `ui/filter-chip.tsx` (label that opens + "Remove <label>" button).
- Preferences (`map/mapPrefs.ts`): every per-browser map setting lives in one versioned JSON object under `remoteterm-map-prefs` (`{ v: 1, prefs: { <name>: value } }`), names = the old key without `remoteterm-map-` (`MapPrefName`, the `PREFS` table). Read with `getMapPref(name, default, isValid)`, write with `setMapPref`; `usePersistedMapSetting(name, ...)` and the `getSaved*` helpers in `mapViewSettings.ts` use them. The first read in a browser without the store migrates the old keys, each decoded as it was written (JSON, '1'/'0', text, number; basemap 'dark' to 'darkgray'), and leaves the old keys in place for an older app; afterwards only the store counts. A new map setting gets a name in `PREFS`, never its own key. None is per radio. Tests seed old keys before the first read, or use `setMapPref`; `test/mapPrefsTestUtils.ts` `savedMapPref` reads what was saved.
- Node popup (`NodeMapPopup.tsx`): primary actions are `Button size="xs" variant="outline"`; Line of sight from here, Orbit, Flyover and Triangulate are items of a `DropdownMenu` ("More", in-place, so it also works in fullscreen).
- Playback (`map/packets/playbackStore.ts`): the replay clock and range live in a per-map store (`useSyncExternalStore`); MapView's animation loop writes it (at most every 150 ms) and only `StorePlaybackBar` reads it, so the clock no longer re-renders MapView or the control panels (audit F10).
- Phase 4 strings: `map_popup_more`, `map_popup_more_label`.
- Phase 3 strings: `map_layer_auto`, `map_time_window_*`, `map_link_window_chip`, `map_guessed_locations_window`, `map_copy_link*`.
- Strings for the regroup live under `map_group_*`, `map_nav_group`, `map_zoom_*`, `map_reset_north`, `map_home`, `map_search_placeholder`, `map_filters_reset_all`, `map_active_filters`, `map_settings_*`, `map_buildings_in_3d*`, `map_legend_*`; the shared pieces use `filter_chip_remove`, `setting_row_*`, `bottom_sheet_*`.

### Empty and loading states (`ui/empty-state.tsx`, `ui/loading.tsx`)

- `EmptyState`: `icon` (lucide), `title`, optional `description` (smaller line), `action` (a button), `className` (padding, `flex-1`, a dashed frame `rounded-lg border border-dashed border-border p-6`), `iconClassName`, `textClassName`. Centred, `text-sm text-muted-foreground`. Text comes translated from the caller.
- `Loading`: the muted `text-sm` loading line in a `role="status"`; `label` defaults to `common_loading`, `spinner` adds a spinning icon. Layout-shaped placeholders stay `Skeleton`/`PaneSkeleton` (see Loading placeholders); a busy button keeps its own spinner.

### Tables (`ui/table.tsx`)

ESLint fails on a raw `<table>`. Use `TableScroll` > `Table` > `TableHeader`/`TableBody` > `TableRow` > `TableHead`/`TableCell`. Defaults are the common look (`Table` `w-full text-xs`, `TableHead` `px-2 py-1 font-medium`, `TableCell` `px-2 py-1`); a caller class wins (tailwind-merge), `w-auto` for a table that should not fill the width. `TableScroll` scrolls sideways and shows a shadow at an edge with hidden columns; its `className` goes on the scrolling box (border, rounding, background), `outerClassName` on the positioned box around it (flex sizing). A box that already has `table-scroll-cue` passes `shadow={false}`. `SortableTableHead` (`sort` `asc`/`desc`/null, `onSort`) sets `aria-sort`, is focusable and sorts on click, Enter and Space; the arrow is the caller's. Cells without both paddings stay raw `<th>`/`<td>` inside the shared table. The Contact Manager and the packet feed are virtualised lists, not tables. A table too wide for a phone uses `useIsPhoneTable()` (below 640 px, `map/controls/breakpoints.ts`) to keep the key columns and stack the rest in the name cell (Fleet, SNMP, Relay reception).

### Stacking (z-index)

Never type a z-index (`z-[200]`, `z-1300`). The scale lives in `index.css` (CSS variables plus utilities), bottom up: page content `z-0`..`z-30`; `z-40` Atlas status bar; `z-50` dialogs, sheets, menus and popovers; `z-rail-tooltip` 60; `z-tap-tooltip` 200; `z-map-overlay` 500, `z-map-chrome` 1200, `z-map-panel` 1250, `z-map-popover` 1300 (map layers, above Leaflet's panes and controls, inside the map's container); `z-screensaver` 5000; buddy 9996 (`BUDDY_Z_INDEX`) and the CRT overlays 9997/9998; toasts on top with sonner's own value. `MapSurface`'s root is `isolate`, so every map layer stays inside the map and any app drawer or dialog (`z-50`) draws above it; an overlay that must cover the whole window from inside the map (the screensaver) switches it to `isolation-auto`.

### Calling the backend (`api.ts`)

- Use `api.*` (built on `fetchJson`: JSON body and header, FastAPI `detail` as the error text, `ApiError` with the status). Code that needs the raw `Response` (its own status checks, a blob, a 204, `FormData`) uses `apiFetch(path, init)` from `api.ts`: `path` starts with `/`, the `./api` base is added, `init` (method, body, `signal`) is passed as it is, and a 401 or a reverse-proxy 403 goes to the sign-in redirect (`utils/authRedirect.ts`) as for every other API call. API paths stay relative (`noAbsoluteApiPaths.test.ts`).
- ESLint fails on `fetch(` (and `window.fetch`) anywhere else. The allowed files are listed in `RAW_FETCH_ALLOWED` in `eslint.config.js`: `api.ts`, the gateway and Wardrive clients (`gateway/api.ts`, `wardrive/api.ts`, `wardrive/reports/saveExport.ts`), `utils/authRedirect.ts` (its session probe; `api.ts` imports that module), `stores/databaseUpdateStore.ts` (asks after every closed WebSocket, so a 401 there must not redirect before the session probe's three failures), and code that loads something other than `/api`: external servers (`los/ahn.ts`, `los/bag3d.ts`, `los/elevation.ts`, `map/engine/basemaps.ts`, `map/engine/buildings3D.ts`, `utils/emojiData.ts`) and static files (`components/CrackerPanel.tsx`, `hooks/useFaviconBadge.ts`). A new file that must load an external URL goes on that list with a comment. Tests are not checked.
- A test that mocks `../api` but stubs the global `fetch` for a component that calls `apiFetch` keeps the real one: `vi.mock('../api', async (importOriginal) => ({ apiFetch: (await importOriginal<typeof import('../api')>()).apiFetch, api: {...} }))`.

### Shared helpers (`utils/`)

One implementation each; use these instead of a local copy:

- `utils/download.ts` `downloadBlob(blob, filename)`: detached link, click, revoke at once. (`share/shareActions.ts` `downloadBlob`, `lib/dashboards/shareFormat.ts`, `lib/wordlistLayout.ts` and the Wardrive export attach the link to the page and revoke later; they keep their own.)
- `utils/timeStamp.ts`: `pad2`, `fileStamp(date)` (`YYYYMMDD_HHMMSS`, local time, for export file names), `toLocalIsoString(date)` (local ISO 8601 with offset, for CSV).
- `utils/csv.ts`: `escapeCsvValue`, `csvNumber`.
- `utils/hex.ts`: `bytesToHex`. (`hexToBytes` copies in `packetPcapng`, `fuotaPayload` and Wardrive differ in how they treat bad input and stay apart.)
- `utils/geo.ts`: `haversineKm(lat1, lon1, lat2, lon2)`. `utils/pathUtils.ts` `calculateDistance` (null-safe, a different float order), `mynode/radar/signalCore.ts` `haversineKm`, `map/packets/packetAnimMath.ts`, `los/geometry.ts` and the Wardrive copies can differ in the last digits and were left as they are.
- Also shared: `utils/clipboard.ts` `copyText`, `utils/jsonEqual.ts`, `utils/visibleInterval.ts`, `utils/dateTimeFormat.ts` `formatDateTime` (follows the clock setting; `utils/localeFormat.ts` `formatDateTime` takes an explicit locale and no clock setting, a different function).

### Chart theme (`components/charts/chartTheme.ts`)

- `CHART_COLORS` (`grid`, `axisText`, `tooltipBg`, `tooltipText`, `primary`, all `hsl(var(--...))` so every theme applies), `CHART_TOOLTIP_STYLE` (spread onto a Recharts `<Tooltip>`), `CHART_TOOLTIP_CONTENT_STYLE` (the box alone, also for a custom tooltip), `CHART_AXIS_TICK` (10 px ticks), `CHART_GRID_PROPS` (dashed horizontal grid).
- `CAT` (`CAT.sky` is `'var(--cat-sky)'`, one entry per category colour) and the shared series orders `CHART_SERIES` (sky, emerald, amber, rose, violet: the colourblind-off chart series), `CHART_SERIES_TELEMETRY` (sensor charts) and `CHART_SERIES_TYPES` (packet types on the link and relay detail charts). A chart that tells series apart by colour also passes each colour through `useSeriesColor()` (or picks `useCvdColors().series`), so colourblind mode swaps in its own palette. See "Colour tokens".
- New charts use these instead of writing the values out. Recharts charts and the hand-written SVG charts in `mynode/charts.tsx`, `mynode/LiveSignalCard.tsx` and `MeshAdvertsPanel.tsx` already do. Left with their own values: `TelemetryPopupChart` (tooltip with only a font size), `EntityGraphCard` (12 px tooltip), and the 11 px and 9 px ticks.

### Font sizes

One scale, in `rem` so every step follows the user's font-size setting (`utils/fontScale.ts` sets the root size). Sizes below are at the default 100%.

| Class | Size | Use for |
| --- | --- | --- |
| `text-micro` | 0.625rem, 10px | badges, chips, uppercase captions, stat-tile labels, the smallest meta |
| `text-tiny` | 0.6875rem, 11px | secondary meta: timestamps, counts, hints under a row, table cells in dense panels |
| `text-xs` | 0.75rem, 12px | small UI text, alerts, metadata lines |
| `text-compact` | 0.8125rem, 13px | dense body text: helper text under settings, list rows, message details |
| `text-sm` | 0.875rem, 14px | body text (the page default) |
| `text-base` and up | Tailwind scale | titles |

- `text-micro`, `text-tiny` and `text-compact` are defined in `src/index.css` (`@theme static`). They set only the font size, no line height, like the `text-[..]` values they replaced. `text-xs` and up are Tailwind's own and also set a line height. In an inline style use `var(--text-micro)` and so on.
- `cn()` (`lib/utils.ts`) knows the three tokens. Without that, tailwind-merge reads `text-tiny` as a colour and drops the text colour next to it (`cnFontTokens.test.ts`).
- ESLint rule `local/no-arbitrary-font-size` (in `eslint.config.js`) fails on `text-[<n>px|rem|em]`, a literal `fontSize` (style object, SVG attribute, `.style.fontSize =`) and `font-size: <n>` in strings. Not checked: tests and `src/wardrive/`.
- Exceptions live in `frontend/font-size-tokens.json`, read by the lint rule and the codemod: `classExceptions` (a value allowed in one file: glyphs in px boxes, the rail avatar badge, the hex dump, inline code in `em`) and `inlineExceptions` (files whose chart or SVG text keeps literal sizes: Recharts ticks and legends, the hand-written SVG charts sized in viewBox units, map marker HTML, the 3D scene labels). `mynode/charts.tsx` must keep `fontSize` 7, 8 and 9: the phone rule in `index.css` (`.mynode-chart text[font-size=..]`) matches those. A new exception gets an entry with its reason.
- Codemod: `python scripts/font_size_tokens.py` rewrites mapped `text-[..]` classes (keeping `sm:`, `hover:`, `!`) and mapped inline sizes, then runs prettier on the files it changed. `--dry-run` lists changes, `--check` lists what is left and exits 1 outside the exceptions, `--stats` counts per value. It is idempotent and keeps line endings. The mapping: 10px and 0.625rem to `text-micro`, 11px and 0.6875rem to `text-tiny`, 12px and 0.75rem to `text-xs`, 13px and 0.8125rem to `text-compact`; folded: 0.65rem to `text-micro` (-0.4px), 0.7rem to `text-tiny` (-0.2px).

### Colour tokens

Colours come from theme tokens, never a Tailwind palette class (`text-amber-600`, `bg-white`) or a colour literal (`'#0ea5e9'`, `'rgb(..)'`) in a component. Pick by meaning:

| Meaning | Text | Fill, border, ring, dot |
| --- | --- | --- |
| Theme surfaces and text | `text-foreground`, `text-muted-foreground`, `text-primary` | `bg-card`, `bg-muted`, `border-border`, `bg-primary` |
| Status: ok, warning, info | `text-success-text`, `text-warning-text`, `text-info-text` | `bg-success/10`, `border-warning/40`, `bg-info` |
| Status: error | `text-destructive` | `bg-destructive/10`, `border-destructive` |
| Text on a solid status fill | `text-success-foreground` (and so on) | |
| A category (chart series, byte field, kind of badge) | `text-cat-purple-text` (and so on) | `bg-cat-sky/20`, `border-cat-violet`, `ring-cat-lime/35`; in TS `CAT.sky` or `'var(--cat-sky)'` |
| Region override | `text-region-override` | |

- Defined in `src/index.css`: the Tailwind colours in `@theme`, the values in the "Colour tokens" block. The older tokens are HSL triplets (`hsl(var(--primary))`); the new ones (`--success-text` and siblings, `--cat-*`) hold a whole colour, so in a style write `var(--cat-sky)`, not `hsl(var(--cat-sky))`.
- `--success-text`, `--warning-text`, `--info-text`: the status colour itself on dark surfaces; on light surfaces (`:root[data-tone='light']`, set from the card's lightness) mixed toward the text colour so the text is at least 4.5:1 on cards, popovers and the page in all 19 themes, colourblind mode included. The plain status tokens are fills and dots; as text they fall under 4.5:1 on several light themes.
- `--cat-<hue>` for red, orange, amber, yellow, lime, green, emerald, teal, cyan, sky, blue, indigo, violet, purple, fuchsia, pink, rose, slate: Tailwind 3's 500 shade on dark surfaces and the 600 shade on light ones. Use them for categories only; a status uses the status tokens. They do not change in colourblind mode: a chart that separates series by colour runs them through `useSeriesColor()` (see "Chart theme"). Not text-safe on every theme; for text use `text-cat-<hue>-text`: the category colour mixed with the text colour (`--cat-text-share` of the category colour: 45% on dark surfaces, 50% on light ones), at least 4.5:1 on cards, popovers and the page for every hue in all 19 themes. Defined only in `@theme`, so in a style write `var(--color-cat-purple-text)`.
- The app always sets `class="dark"` on `<html>` (`index.html`), so a `dark:` variant always applies, on light themes too. Do not use `dark:` to pick a colour per theme; the tokens already change per theme.
- `python scripts/colour_tokens.py --contrast` prints the contrast of the new tokens (status text, category colours, category text) and `--ring` on every theme against card, popover and page.
- ESLint rule `local/no-hard-coded-colour` (in `eslint.config.js`) fails on palette classes (white and black included), arbitrary colour values (`text-[#fff]`, `text-[hsl(var(--x))]`), hex colours and `rgb()`/`hsl()` with literal numbers in strings. Not flagged: shadows (`box-shadow`, `drop-shadow(...)` in black with alpha), `#123` after `issue`, `PR` or `see`, tests and `src/vendor/`.
- Exceptions live in `frontend/colour-tokens.json`, read by the lint rule and the codemod, each with a reason: `dirExceptions` (map layers, engine and packet animation, share-card canvases, Wardrive, line of sight, the 3D visualizer), `fileExceptions` (theme and colourblind palettes, avatar colours, QR code, canvases, map component files, the packet-type colour table `mynode/packetTypeColors.ts`) and `valueExceptions` (one class or literal in one file: map markers and legend swatches, the Mesh Health heat ramp, the picture preview and QR backgrounds, the distress banner tints). A new exception gets an entry with its reason.
- Codemod: `python scripts/colour_tokens.py` rewrites palette classes (keeping variants, `!` and the opacity: a status hue to the status token, text to the `-text` token; in the `categoricalFiles` every hue to `cat-<hue>`, text to `cat-<hue>-text`), drops the `dark:` and `cvd:` classes that only repeated or swapped that colour, turns `text-[hsl(var(--x))]` into `text-x` when `--color-x` exists, rewrites a string that is only a Tailwind palette hex to `'var(--cat-<hue>)'`, and points a chart's own copy of a shared series list at `chartTheme.ts`. Then prettier on the changed files. `--dry-run`, `--check` (exits 1 outside the exceptions), `--stats` (counts per kind and file, the `themes*.css` selectors that name a utility class, every mapping with its colour before and after on the `original` and `light` themes), `--contrast`. Idempotent, keeps line endings.
- `themes.css` and the `themes-mceu*.css` files still name utility classes in about 65 selectors. They draw theme chrome that a token cannot hold: gradients and glass on `.bg-card`, `.bg-popover`, `.bg-primary` and the message bubbles, the bubbles' coloured left bars, Windows 95 bevels and its blue title bar (`.conversation-header .text-*`), the iOS outgoing bubble's white text, MCEU radii, raised panels and selected rows. A rule that only set a colour equal to the token was removed (Monochrome). Recolour through the token, not with a new utility selector.

### Canonical style reference

`SettingsLocalSection.tsx` contains a **ThemePreview** component with a collapsible "Canonical style reference" section. This is the authoritative catalog of text sizes, button variants, badge patterns, and interactive elements used throughout the app. **When adding or modifying UI, match the patterns shown there rather than inventing new ones.**

Key conventions documented in the reference:

- **Text sizes** come from the font-size scale (see Font sizes above): `text-micro` (10px), `text-tiny` (11px), `text-xs`, `text-compact` (13px), `text-sm`, `text-base`, `text-lg`, `text-xl`. No `text-[..]` values: ESLint fails on them.
- **Group titles** (sub-section headings within settings tabs) use `<h3 className="text-base font-semibold tracking-tight">`. These separate major groups like "Connection", "Identity", "MQTT Broker". When a group contains named sub-items (e.g. "Contact Management" → "Blocked Contacts", "Bulk Delete"), use `<h4 className="text-sm font-semibold">` for the children and nest them inside the parent group's `div` instead of separating with `<Separator />`.
- **Helper / description text** uses `text-compact text-muted-foreground` (13px). This is for explanatory paragraphs under inputs or sections - not for metadata, timestamps, or alert text which stay at `text-xs`.
- **Metadata labels** use `text-micro uppercase tracking-wider text-muted-foreground font-medium` for compact category tags like "Push-enabled conversations" or "Registered Devices".
- **Buttons** use the shadcn `<Button>` component. Semantic color overrides (danger, warning, success) use `variant="outline"` with `className="border-{color}/50 text-{color} hover:bg-{color}/10"`.
- **Badges/tags** use `text-micro uppercase tracking-wider px-1.5 py-0.5 rounded` with `bg-muted` (neutral) or `bg-primary/10` (active).
- **Clickable text** (copy-to-clipboard, navigational links) uses `role="button" tabIndex={0}` with `cursor-pointer hover:text-primary transition-colors`.

### Region-scope adoption panel

`MeshTrendsHistoricalPanel.tsx` (Mesh Health > Trends "Historical" tab) renders `stats.region_scope_24h` via `RegionScopeStatsPanel`. Two presentation rules exist because regional adoption is currently very sparse, and both are deliberate:

- **Fractions, not bare percentages.** "3 of 117" carries the sample size that "2.6%" hides.
- **The traffic percentage is withheld** when the scoped count is at or below `false_positive_floor` (corrupt-capture noise) or when the share would round to `0.0%`. The floor caveat is always shown alongside a non-zero scoped count. The sender figure is never suppressed - it requires successful decryption and so carries no noise.

Traffic and sender figures use different denominators (all channels vs. decryptable-only) and are not expected to match.

## Security Posture (intentional)

- No authentication UI.
- Frontend assumes trusted network usage.

## Testing

Run all quality checks (backend + frontend) from the repo root:

```bash
./scripts/quality/all_quality.sh
```

Or run frontend checks individually:

```bash
cd frontend
npm run format:check   # Prettier; CI gate. Run `npm run format` to fix.
npm run lint
npm run test:run
npm run build
```

`format:check` is a required CI check (`frontend-checks`): a PR goes red if any
file under `src/` is not Prettier-clean. Run `npm run format` before committing
frontend changes, or format just the files you touched
(`npx prettier --write <paths>`).

Windows caveat: a local `npm run format:check` flags every file with CRLF line
endings (Prettier is configured `endOfLine: lf`), so it can report hundreds of
false positives from your checkout, not your edits. CI checks out LF and only
fails on real formatting issues. To see whether *your* change is clean without
the CRLF noise, run `npx prettier --check` on the specific files you edited, or
trust CI. Do not "fix" files you did not touch.

`npm run packaged-build` is release-only. It writes the fallback `frontend/prebuilt`
directory used by the downloadable prebuilt release zip; normal development and
validation should stick to `npm run build`.

Waits in tests (`waitFor`, `findBy*`) get 5 s, set once in `src/test/setup.ts`
(Testing Library's own default is 1 s); a whole test gets 20 s
(`vitest.config.ts`). Both are headroom for load: the suite runs one worker per
CPU thread, and a wait on an asynchronous render that settles in a few hundred
ms alone has been measured past 1 s inside a full run. Do not lower either to
make a failing test report sooner, and prefer waiting for the thing you assert
(`findByTestId`, a specific `waitFor`) over a fixed delay.

The suite runs in Vitest's `vmThreads` pool (`vitest.config.ts`): jsdom is
created once per worker and each test file runs in its own VM context, so
module state and `vi.mock` stay per file. Creating jsdom per file (the default
pool) was half of the run time. The VM context lacks some Web APIs that Node
has; `src/test/setup.ts` fills in `crypto.subtle`, `ReadableStream`,
`WritableStream`, `TransformStream` and `DecompressionStream` from Node when
they are missing. A test that needs another such API and fails with
`ReferenceError: X is not defined` belongs on that list.

When touching cross-layer contracts, also run backend tests from repo root:

```bash
PYTHONPATH=. uv run pytest tests/ -v
```

## Errata & Known Non-Issues

### Contacts use mention styling for unread DMs

This is intentional. In the sidebar, unread direct messages for actual contact conversations are treated as mention-equivalent for badge styling. That means both the Contacts section header and contact unread badges themselves use the highlighted mention-style colors for unread DMs, including when those contacts appear in Favorites. Repeaters do not inherit this rule, and channel badges still use mention styling only for real `@[name]` mentions. Reactions are not mentions even though a channel reaction names its target (`@[Name]👍` plus a hash line): `messageContainsMention` skips them via `isReactionPayload`, and the backend unread query does the same through the `is_reaction_text` SQL function (`app/reaction_payloads.py`).

### RawPacketList autoscroll, pause, and fold

`RawPacketList` sticks to the latest packet on every update when its `autoScroll` prop is true (the default). Both packet tabs expose an "Autoscroll" checkbox (default ticked, session-only - intentionally not persisted). With `autoScroll` off in newest-first mode the list would otherwise keep pushing the read rows down as new packets prepend, so a `useLayoutEffect` compensates `scrollTop` by the height the list grew, holding the viewed rows in place (oldest-first needs none - new rows append below the fold). Toggling autoscroll back on jumps to the newest edge immediately.

Both tabs also have a **Pause** button. Pausing snapshots the current list into view state and freezes the display; incoming packets keep flowing into the store but are only counted behind a "N new" badge until Resume. On Packet History the button is disabled outside a live preset and the snapshot is cleared when leaving live mode. Session-only.

The Filters modal's **"Group repeats by content"** toggle drives `RawPacketList`'s `groupByContent` prop, which folds packets sharing content (same payload across different paths) into one row badged `×N`. The fold key comes from `utils/rawPacketContent.ts` (`getRawPacketContentKey` strips the routing path via `analyzeStructure` and caches per packet; `foldPacketsByContent` groups, representative = newest sighting).

### RawPacketFeed sort order

`RawPacketFeedView` has a "Sort order" `<select>` (Oldest first / Newest first) next to the Filters button. It drives `RawPacketList`'s `newestFirst` prop, which flips the timestamp sort. Autoscroll sticks to the newest packet's edge in either direction (bottom for oldest-first, top for newest-first). Unlike autoscroll, the choice is persisted server-side in `app_settings.packet_feed_sort` (`'oldest' | 'newest'`, default `'oldest'`) and threaded down from `App.tsx` via `conversationPaneProps` (`packetFeedSort` + `onSaveAppSettings`).

### Mesh Health "Spam & bots" tab

- Tab key `spam-bots` in `MeshHealthView` (stored with the other tabs in `rtfm-meshhealth-tab`). It uses the shared time selector and auto-refreshes on the 30m and 1h ranges. Every request gets a number (`latestRequest`) and only the newest may show its answer, so a slow refresh that lands after a window or channel switch is dropped. `AddToBotListDialog` calls `onAdded` on success, which loads the report again.
- `utils/filterStatsReport.ts` holds the report types and every derived form: `scrambleReport` (sender names to `user-xxxxxxxx`, keys removed, non-public channels to `channel-xxxxxxxx`, OpenHop rule names that do not start with `rtfm-spam:` to `rule-xxxxxxxx`), `buildSummaryText`, `sendersCsv` / `channelsCsv` / `sourcesCsv`, `buildJsonReport`. All are pure and built from the loaded report. Codes come from `getSessionScrambler()`, a random table kept for the page load (`crypto.getRandomValues`; `crypto.subtle` is not available on a plain http LAN address).
- Each channel row carries `protected` (Spam Guard protects it). The channel table shows a Protected badge and a session-only "Protected channels only" toggle; the channel filter adds "(Protected)" to the option text only, so summaries and exports keep the plain name.
- The four trend series: spam, malformed and duplicates use theme tokens (`--destructive`, `--warning`, `--info`); bots use a fixed violet, because several themes (DarkDutch, mceu-light, high-contrast) make `--primary` the same blue as `--info`. Colourblind mode swaps all four through `useSeriesColor`.
- A channel key is in the report for the channel filter only; `buildJsonReport` and the CSV files leave it out. `buildCsv` puts a leading quote on a text cell that starts with `=`, `+`, `-` or `@`.
- `AddToBotListDialog` takes a `BotListTarget` (a subset of `Message`), so the senders table can open it for a sender row.

### Mesh Health contacts-table page size

`MeshAdvertsPanel` shows `MeshIngestLimits` under its summary tiles: the counters of `GET /packets/mesh-health/ingest-limits` (new contacts in the last hour against the limit, what was left out since the app started), refreshed every 30 s while the page is visible. `ContactAdvertClockNotice` (in `ContactInfoBody`, identity column) appears while `contact.advert_stale_count > 0`: adverts of that node are left out because their time is older than one received before; its button calls `api.resetContactAdvertClock`.

`MeshAdvertsPanel`'s "All Advertised Contacts Heard" table has a "Show max rows" `<select>` (10/25/50/100/All) in the block header. It drives the existing client-side pager; `All` (value `0`) renders every row and hides the pager. The choice is persisted server-side in `app_settings.mesh_health_page_size` (`int`, `0` = all, default `50`) and threaded from `App.tsx` via `conversationPaneProps` (`meshHealthPageSize` + `onSaveAppSettings`) → `MeshHealthView` (`pageSize`) → `MeshAdvertsPanel`. Same convention as `packet_feed_sort` above.

### Initial bundle

The entry chunk carries no map engine (maplibre-gl) and no charts (recharts):
both arrive with the first view that needs them. Keep it that way: a module on
the boot path (App, AppShell, Sidebar, ConversationPane, MessageList,
ChatHeader, the info panes and what they import) loads such a view with
`lazy()` + `Suspense` (inside a `PageErrorBoundary`), or the library with
`import()` at the point of use (`share/cardView.ts` for `basemapCapture`).
Small helpers that boot code needs from a heavy module live apart from it
(`utils/contactTypeLabel.ts`, `share/basemapLoadError.ts`). `ContactInfoPane`
loads `ContactInfoBody` on first open, `ChannelInfoPane` loads
`ChannelHopWidthChart`, `ChatHeader` mounts `LocationPickerModal` from its
first open on, `LineOfSightDialog` loads `LineOfSightPanel`. To check, build
and search the `index-*.js` chunk for `Style is not done loading` (maplibre)
and `recharts-wrapper` (recharts); both must be absent.

## Editing Checklist

1. Run `npm run format` (Prettier) before committing; `format:check` is a CI gate. See Testing for the Windows CRLF caveat.
2. If API/WS payloads change, update `types.ts`, handlers, and tests.
3. If URL/hash behavior changes, update `utils/urlHash.ts` tests.
4. If read/unread semantics change, update `useUnreadCounts` tests.
5. A new keyboard shortcut gets a row in `components/ShortcutHelpDialog.tsx` (the `?` list). Single-key shortcuts use `isPlainShortcutKey` (`utils/sidebarShortcut.ts`).
6. Keep this file concise; prefer source links over speculative detail.

## Internationalization (i18n)

User-facing strings are localized (EN default, plus NL and DE). See the spec at
`docs/superpowers/specs/2026-09-10-i18n-en-nl-de-design.md`.

Catalog loading (`src/i18n/catalogs.ts`): `en.json` is in the main bundle (it
is the fallback for every missing key); `nl.json` and `de.json` are chunks of
their own, loaded with `loadCatalog(locale)`. `I18nProvider` holds its first
render (renders nothing) until a saved NL/DE catalog is in, up to 3 s, then
starts in English and switches when it arrives; a failed boot load shows
English and keeps the saved choice. A runtime switch applies once the catalog
is loaded; a failed load keeps the current language and shows an error toast
(a later pick retries). `localePreload()` in `vite.config.ts` writes a short
script into `index.html` that adds a `modulepreload` for the saved language's
chunk, so it downloads alongside the main bundle. Anything that needs a
catalog synchronously imports the JSON file itself (tests do); the provider's
maps are not exported. `src/test/setup.ts` loads NL and DE before every test
file, so provider tests read Dutch or German text at once;
`i18nProvider.test.tsx` covers the on-demand path with
`resetLoadedCatalogsForTests` and `catalogLoaders`.

Wording: labels, headings and buttons use sentence case ("Last heard", "Add
channel"); page, product and protocol names keep their capitals ("Mesh Health",
"Spam Guard", "MeshCore"). English strings use American spelling ("color",
"neighbor", "canceled"), and an ellipsis is written `...`. Buttons that only say
Cancel or Save use `common_cancel` / `common_save`; do not add another key for
the same word.

### Glossary (English UI terms)

| Say | Not | Meaning |
| --- | --- | --- |
| advert | advertisement | a node's announcement packet |
| node | device | anything on the mesh |
| contact | | a node (person or machine) stored in the app |
| companion | client | the node type a person chats from |
| repeater | relay | the node type; "relay" only for the act or role of forwarding a packet |
| room server | room | the node type; "room" only inside its name |
| channel | group | a shared chat; "group" is a contact group or a sidebar tool group |
| packet | raw packet | "raw packet" only where it contrasts with a decoded message |
| favorite | favourite | |
| Sync now | Sync Now | |
| settings | configuration, config | the app's own options; "config" for a radio's or repeater's configuration |
| Remove / Delete / Clear | | Remove takes something off a list and keeps it; Delete destroys it; Clear empties a field or a whole list |

### What lint catches

Besides JSX text (`i18next/no-literal-string`), ESLint fails on a `placeholder`,
`title`, `aria-label`, `alt` or `label` literal of two or more words, and on an
error's own `.message` used as a toast title. Write
`toast.error(t('..._failed'), { description: err instanceof Error ? err.message : undefined })`.

Rules for new strings:

- Never hardcode a user-facing literal. Call `t('key')` from `useT()`
  (`src/i18n`). This covers visible text, `aria-label`, `placeholder`, `title`,
  `alt`, and Sonner `toast.*` messages.
- Keys are flat `snake_case` with a domain prefix: `common_`, `nav_`, `chat_`,
  `contact_`, `channel_`, `repeater_`, `packet_`, `map_`, `settings_`, `toast_`,
  `visualizer_`, `command_`, `a11y_`, `error_`. Add a prefix if a new domain
  appears.
- Add every key to all three catalogs: `src/i18n/locales/{en,nl,de}.json`.
  `en.json` is the source of truth; the parity test (`src/test/i18nParity.test.ts`)
  fails if the key sets differ. If a NL/DE translation is unknown, copy the
  English value - the runtime falls back to English anyway. Translations come
  back from rtfm-ev-i18n with `python scripts/i18n/pull_translations.py`, which
  rewrites nl.json and de.json from its latest release. Run that repo's i18n
  workflow first (Actions, i18n, Run workflow) so the release includes your
  newest drafts.
- Interpolation uses single-brace `{name}` tokens; pass params as
  `t('key', { name: value })`.
- Counted strings use a plural object `{ "one": "...", "other": "..." }` and are
  called with `{ count }`; `Intl.PluralRules` selects the form. Do not hand-roll
  `count !== 1 ? 's' : ''`.
- Do NOT translate brand/protocol tokens (MeshCore, RTFM, channel keys, hex
  pubkeys), log lines, or test fixtures.
- Locale-aware number/date formatting: use `src/utils/localeFormat.ts` or pass the
  active locale (from `useLocale()`) to `Intl`/`toLocaleString`.

### User Guide content

The in-app User Guide (`#manual`, sidebar Tools > User Guide) is plain markdown
per locale in `src/content/manual/{en,nl,de}.md`, imported with Vite `?raw` and
parsed by `utils/manualMarkdown.ts` (a small subset: `<!-- id: x -->` section
markers, `##`/`###`, paragraphs, `-`/`1.` lists, bold, italic, code, http(s)
links). It renders to React elements, never HTML strings. When user-facing
behavior changes, update all three files. Keep the same ordered `id` markers in
each and no em dashes: `src/test/manualContent.test.ts` enforces both. Use the
UI label text from the matching locale catalog so the guide matches the screen.
The same files are also published to the GitHub Pages docs site as
`/guide/<lang>/` (`scripts/build/stage_pages_site.py`, `.github/workflows/pages.yml`),
with the `id` markers as section anchors; keep them stable, since site links
and the language switch depend on them.

Translation strings for NL/DE are adapted in part from kiekr-i18n by Marcel
Verdult (@marcelverdult), https://github.com/marcelverdult/kiekr-i18n, CC-BY 4.0.

### Triangulation link-out (plan [13])

`utils/triangulatorLink.ts` builds `https://triangulator.dutchmeshcore.nl/?prefixes=<first 6 hex>` for a node (the DMC triangulator's own deep-link form: 2/4/6-hex path-hash prefixes, optional `:count` weights, `prefixes2`, `hop2`, `cluster`; it auto-runs discovery from the public mc-radar / map.meshcore.io feeds). Shown as "Triangulate on triangulator.dutchmeshcore.nl" in the contact info identity section (`ContactInfoBody`, independent of configured analyzer sites) and as a "Triangulate" link in the map node popup (`map/NodeMapPopup.tsx`). It is a link-out, not an embedded estimator: the plan rejected a from-scratch port as a separate large plan.
