# Protection

The host repeater, Spam Guard and the chat filters that hide unwanted messages. Spam Guard has its own page in the **Protection** group of the sidebar once it is switched on; the switches are under **Settings > Protection** and **Settings > Host repeater**.

Per-screen detail: User Guide sections Spam Guard, Protection and Bot lists ([English source](../../frontend/src/content/manual/en.md#tools)).

## Host repeater

RTFM-EV can judge every packet its radio receives the way a repeater would: MeshCore forwarding rules, `flood.max`, region and loop settings, the DMC packet filter, DMC duty-cycle region gating, OpenHop-style policy rules (modelled on the [jhuebert/MeshCore](https://github.com/jhuebert/MeshCore) repeater filter) and an advert limiter. Configure it under **Settings > Host repeater**.

- **Shadow mode** shows what would be forwarded or dropped, the host latency and the airtime the forwards would use. It never forwards; only the opt-in neighbour poll (below) transmits.
- **Armed mode** forwards for real. It needs all of: `MESHCORE_HOST_REPEATER_ENABLED=true`, the admin switch in Settings, a non-OpenHop radio with firmware raw send (companion v1.16+), firmware client repeat off, an EU sub-band whose duty-cycle limit meets the configured minimum, and a confirmation in the browser.
- It disarms itself when the connection to the radio is lost, also when it is back within a second (opt-in re-arm on reconnect), when firmware client repeat is found on, when the radio's frequency, modulation or identity changes, when raw sends keep failing, when measured transmit airtime over the last hour exceeds the sub-band limit, or when the forward queue is stuck. **Disarm** in Settings and `POST /api/radio/host-repeater/disarm` are the kill switch. It always starts disarmed after a restart, and a **Repeating** badge shows in the top bar while armed.
- Armed mode and shadow mode each have their own allowances: the advert window and the advert limiter per node, the rate limits per type, the daily limit of the channel whitelist, throttled rules, the rules per node and per conversation, and the airtime per minute. What shadow mode would have sent takes nothing from armed mode, and trying something out in shadow mode, or a lost connection, does not give a node a new allowance in armed mode. What was heard counts in both: which packets were already seen, the airtime per neighbour, and an answer to a request. So does the newest advert time per node. An advert that was not sent after all, because it was too late, the queue was full, the radio was busy or refused it, or the repeater was disarmed, does not count for its node.
- An automatic re-arm that waits for the radio is dropped when you turn off the admin switch or **Re-arm after a radio reconnect**, or click **Cancel re-arming**. It is also dropped when another radio connects, or the same radio with another frequency or modulation. After that the repeater only arms again with a confirmation, and Settings and the log say why. After every lost connection the repeater sends nothing until the radio on the new connection has said which one it is. RTFM-EV keeps asking until it answers, and **Arm live repeating...** waits for that too.
- It forwards on the main mesh frequency, like an OpenHop repeater. **Make sure you are allowed to operate a repeater where you are.**
- The forwarding budget is sized to the band in use. Besides the **airtime per minute** setting, forwards and your own sends together stay below 90% of what the duty-cycle limit of the sub-band allows per hour (32 seconds on a 1% band, 5.4 minutes on a 10% band). When that is used up, forwarding pauses with the reason **Airtime budget used up** and picks up again by itself as the hour moves on. The statistics show how much of it is used. The measured-airtime check above stays as the last safeguard.
- **Region gating** (`dc.gate` in the DMC firmware, off by default) closes flood regions from the outside in while the radio is busy: first floods without a region, then the broadest regions. The deepest layer and the home region stay open. Every 10 seconds the gate looks at the share of the last 60 seconds spent transmitting. Above the threshold (5%, about 3 seconds) it closes one more layer, below threshold minus hysteresis (3%) it opens one. Keep the hysteresis below the threshold, or closed regions never open again.
  - The gate counts what was handed to the radio, and in shadow mode also what the repeater would have sent. That part does not count for the gate of armed mode. Your own messages, adverts and acknowledgements come from the radio's transmit counter, which RTFM-EV reads once a minute in whole seconds. They reach the gate up to a minute late, so short bursts of your own are seen less precisely than a repeater sees them. If the radio does not answer that reading, they are not counted.
  - Forwards alone cannot go above the **airtime per minute** setting (3.6 seconds by default, 6%). A threshold above that only closes regions when your own sends come on top.
  - Until December 2026 the threshold was a share of an hourly airtime budget, with 70 and 10 as defaults. Those values are not carried over: a gate that was on stays on and starts with 5 and 2. The gate now also works outside the EU 863-870 MHz band; the DMC firmware suggests 35 to 50 where no duty-cycle limit applies.
- **The DMC packet filter** follows the `dmc-dev` repeater firmware (state of 26 December 2026): a minimum SNR, hop and rate limits (with soft cutoff), minimum path hash size, blocked channels, a channel whitelist, made-up hops, an airtime gate per neighbour, rules by public key, checks per conversation, the malformed scan, a per-node advert window, blocked path prefixes, a loop check, an advert time check, a hop limit for floods without a region, sender and text rules (block, throttle or a share of matches), exceptions for trusted senders, a message age limit in both directions, and a dry-run mode that counts drops without dropping. Every setting is off until you set it.
  - **Patterns** in sender rules, text rules and exceptions: `a|b` either one, `[0-9]` one character from a set (`[^0-9]` not from it), `x{2}`, `x{1,3}` or `x{2,}` a count, `.{0,8}` any characters, `\s` one whitespace character, `\` before a special character to match it literally. A sender has to match whole unless the pattern ends in `*`; text matches anywhere unless the pattern starts with `^`, and has to end the text when it ends in `$`. Case counts. A pattern with broken syntax is refused when you save. If you saved a rule with one of these characters before they had a meaning, check it: `a|b` used to match the three characters `a|b`.
  - **Blocked channels** and the whitelist apply to group messages and to group data. Until December 2026 a blocked channel stopped its messages only. A name with **on the hash byte only** matches every channel that shares its hash byte, without checking the key.
  - **Blocked path prefixes** (at most 16) normally match on any hop. **Match blocked prefixes on** can narrow that to the first 1, 2 or 3 hops: only what entered the mesh through a listed repeater is dropped then. The statistics count what such a prefix matched further along the path.
  - **More checks** holds the options most repeaters do not need. All are off by default:
    - **Made-up hops** (`filter forged`) drops a channel message or channel data when the first hops of its path are all on your list, in any order. How many is **Hops that must be on the list** (2 to 8, 3 by default). The list holds at most 128 hashes of 2 or 3 bytes and is empty by default, which turns the check off. Enter each hash in the length it has in the path.
      - **Fill in the 52 known hashes** adds the list from the DMC firmware documentation, for the spam generator on the Dutch mesh. **These are real repeaters that had nothing to do with the spam**: the generator only uses their hashes. Do not put them under blocked path prefixes, or everything that passes through them is dropped. The list stays editable.
      - **Ordinary messages can be dropped too**: one that really starts at listed repeaters in a row looks the same. Turn on **Dry-run** first, look for a few days at what the check would drop, and remove hashes that real routes near you start with.
      - **Show names** lists the hashes by the names of the repeaters in your contacts, where one fits. A hash is only the first 2 or 3 bytes of a key, so when more than one repeater fits, the hash stays in front, with two of the names and how many more there are. The button is also at the airtime per neighbour in the statistics.
    - **Airtime gate** (`filter air gate`) stops forwarding channel messages, channel data and adverts from a neighbour whose floods used up the limit in the past hour. Direct messages, logins and channels on an active whitelist still pass. The limit is the legal one for your frequency (10% on 869.4-869.65 MHz) unless you set a percentage. Outside 863-870 MHz there is no legal limit, and the gate does nothing until you set one.
      - This is not the airtime budget of the host repeater itself. The budget limits what this repeater sends; the gate looks at what one neighbour sends.
      - The statistics show the airtime per neighbour, also with the gate or the whole filter off. **Look at that for a few days before you turn the gate on**: a well-placed repeater mostly sends other people's traffic and reaches the limit too. A message that is dropped is not forwarded again when a copy arrives through another neighbour.
      - Neighbours are told apart by the first 2 bytes of their hash. The figures are an indication, not proof. Channel floods whose hops are all on the made-up hops list are not counted for a neighbour.
      - Time expires in steps of 5 minutes, so the window is 55 to 60 minutes. The 32 busiest neighbours are kept, in memory.
    - **Rules by public key** (`filter key`) block one node, or let one packet per so many seconds through. A rule is 8 to 16 hex digits, the start of the public key; paste a whole key and the first 16 are used. At most 16 rules; when several fit, the longest counts.
      - A rule works on adverts and logins, the packets that carry the whole key of their sender, as floods and as direct packets.
      - A rule also applies to your contacts and favourites. The node does not have to be in your contacts: the rule works on the key, and the list only says **not in your contacts** where a name would be.
    - Try the next three checks in **dry-run** first: they can drop ordinary traffic too. Nodes are told apart by the first byte of their key, except the sender of a login, so different nodes can share a budget or a hold.
    - **Limit per conversation** (`filter flow`) gives every conversation its own packet budget, before the rate limits all traffic shares. Two nodes that keep polling each other run out, and the others keep their share.
      - There are four kinds: requests and answers (3 packets in a row, full again after 60 seconds), direct messages and paths (6, 20 s), channel messages (10, 12 s) and logins (4, 150 s). 0 in a row turns a kind off. With the default, the fourth quick request in a row is already dropped.
      - A conversation is the two nodes in one direction. For a login it is the key of the sender and the node it logs in to, for a channel message the channel and the first repeater.
      - A conversation whose packets come at an even pace gets its budget back at half the speed.
      - The statistics show how many conversations are being followed, and what each kind dropped.
    - **Logins to many nodes** (`filter flow sweep`) drops a login when one key already tried the set number of other nodes (1 to 8) within the period, counted from its first login.
    - **Requests nobody answers** (`filter flow dead`) counts flooded requests and logins from one node to another. After the set number without an answer only one per period is forwarded. An answer from the other node, flooded or direct, lifts that, if this repeater is the one that has to pass it on. The figure in shadow mode can run high: nothing is forwarded there, so requests that only this repeater could deliver stay without an answer.
    - **Your contacts** in these three checks are the ones chosen under **Always pass traffic from or to**. Conversations with them get a larger budget (4 times by default, not for channel messages), and requests from or to them are never held back. The login check leaves out logins from a contact, not logins to one: a device of your own that is not a contact here can hit the limit when it logs in to several of your repeaters. When RTFM-EV knows only part of a contact's key, that contact counts as a stranger in all three checks.
    - **Also check direct packets** (`filter flow direct`) applies the limit per conversation and the login check to direct packets too. It is off by default. Without it, and without a rule by public key, the filter does not touch direct packets.
    - **Loop check** drops floods whose path holds the same 2- or 3-byte repeater hash twice.
    - **Advert time check** drops a flood advert that is not newer than the last one forwarded for the same node, or that is stamped more than a set number of minutes ahead (60 by default).
    - **Hop limit without a region** is a second hop limit per packet type, for floods without a region only.
    - **Channel whitelist** forwards group messages and group data on the listed channels only (at most 16). An empty list has no effect. With a **daily limit**, a channel that is not listed may still send that many packets a day. They are counted per channel hash byte; a channel that goes over the limit is blocked until a day has passed in which it stayed within it.
  - The daily counts, the last advert times, the airtime per neighbour and the conversations are kept in memory and start empty after a restart, as on a repeater. The statistics have a button to clear each of them.
  - **Reset the filter to its defaults** turns the filter off and empties every list, including watched channels and exceptions. Your choice under **Always pass traffic from or to** stays. It is in use after **Save**, and **Undo template** takes it back. After a save the key of a private channel is gone, so undo leaves that channel out.
  - Not in RTFM-EV: the firmware's multipart check (`filter multipart`). It has no effect: neither the firmware nor the host repeater forwards multipart floods.
  - One known difference: the firmware counts rate windows in whole seconds, the host repeater in fractions. At the edge of a window a rate limit can decide differently on a single packet.
  - **Watched channels** are the ones the rules and the age limit can read besides Public. A `#` channel needs only its name. A private channel needs its key (32 or 64 hex digits). The key is stored in the database, so it is in your backups, but it is never shown again or sent to a browser, and the name of a private channel is not published over MQTT.
  - **Allow exceptions** let a sender past the sender and text rules on one channel or on all of them. Rate limits, the age limit and blocked channels still apply.
- **Filter templates** fill in the packet filter with ready-made settings against the spam seen on the Dutch mesh from May to December 2026. They are copies of the spam templates in the [Dutch MeshCore toolbox](https://toolbox.dutchmeshcore.nl/#/filter-templates), and **Load a template file** takes any other file in that format.
  - Choosing one shows what it changes. **Use this template** only edits the form, in dry-run unless you untick that; it is in use after **Save**. It replaces the whole filter except the watched channels and their keys, the allow exceptions and the bypass for contacts. **Undo template** fills in the filter from before it, also after a save, in the browser that applied it.
  - They set higher hop limits than the filter's defaults, because Dutch routes are long: the defaults alone stop 17 to 36% of the ordinary floods.
  - Every template hits ordinary traffic too. On stored packets from four Dutch observers (12 to 19 December 2026), run through this repeater's own engine, they also stopped this share of the ordinary floods:

    | Template | Sets | Ordinary floods stopped |
    | --- | --- | --- |
    | Persona names | Six sender rules on Public | 0.7-1.1% |
    | Direct-message floods | 10 direct messages a minute, tapering from 6 | 0.9-1.3% |
    | 1-byte flood emergency | Minimum path hash size 2; only while such a flood runs | 12-15% |
    | Entry area | 8 direct messages a minute, persona names, malformed scan | 1.4% |
    | Busy city repeater | 10 direct messages a minute, persona names, malformed scan | 1.2% |
    | High site | As the city, with lower hop limits for direct messages, acknowledgements and logins | 1.3% |
    | Rural relay | As the city, with a hop limit of 32 for channel messages and paths | 0.4% |

  - Five of the templates also turn on the loop check. The shares in the table were measured before the host repeater had it, so without it. Settings the host repeater does not have are skipped and named. A list that the file marks as incomplete (`clipped`) leaves your own list as it is. Private channel keys in a file are never taken over.
  - Not tested on air.
- **Neighbour poll** (opt-in, transmits): every 12 to 336 hours it sends one zero-hop repeater discover and asks each neighbour for its flood regions, like a DMC observer repeater. The neighbours table also fills from zero-hop repeater adverts.
- With the community MQTT integration, the host repeater can publish the DMC observer `filter` topic (filter counters and region gate state) and this node's own `neighbors` topic. Both are opt-in per integration and only publish while the host repeater is in shadow or armed mode; shadow counters are marked `dryrun`. The `filter` message also has the sections `loop`, `whitelist` (with `limit`), `unscoped`, `path_first`, `forged` and `air_gate`, and `advert.time`, with the names the DMC observer firmware uses. They hold settings and counts only, no channel names or hashes: for made-up hops the length of the list, for the airtime gate the number of neighbours at the limit. The section `flow` has the checks per conversation. For rules by public key the total number of drops is published (`totals.key`), not the rules with their keys, which the firmware does publish. The list `top_sources` holds the first byte of the key of the senders with the most drops, as it did before and as in the firmware; senders dropped by these checks are in it too. A rule the host repeater does not have is left out of the message.

## Spam Guard

Spam Guard detects channel spam behaviour and, in Protect mode, keeps the host repeater or a connected OpenHop node from forwarding it. It is modelled on [openhop-spamguard](https://github.com/flackrat/openhop-spamguard) and written from scratch for RTFM-EV. Switch it on under **Settings > Protection > Spam Guard**; a **Spam Guard** page then appears in the sidebar.

> [!IMPORTANT]
> **A repeater is shared.** What your repeater does not forward disappears for everyone downstream, and they cannot see why. Run Monitor for a day before you switch to Protect.

How it judges:

- **Behaviour, never people or opinions:** the same text under several made-up or brand-new names, floods of copies, repeaters that spam enters the mesh through, and a repeater that keeps changing its identity. There is no "block this sender" button, and every automatic block expires.
- **Monitor** (the starting mode) detects and shows spam without blocking anything. **Protect** makes the host repeater drop what a block catches. That only has an effect on air while the host repeater is armed; in shadow mode you see what would have been dropped.
- **Known people** (names seen sending three genuine messages) pass the blocks that hold people. On a fresh start, and after forgetting what it learnt, Spam Guard learns them from the chat RTFM-EV stored in the last day. A regular caught by a block while heard from their usual repeater keeps counting towards known, and regulars saying the same greeting never make a spam campaign. **Lockdown** lets only known names through for a while during a heavy attack, each from the repeaters they are usually heard from. Messages from normal-looking names that were held are listed with **Let through**.
- **Repeat guard:** one name sending the same message more than 3 times in 10 minutes gets further copies held back for an hour. Their first copies, and anything else they say, still go out; other people quoting it are not affected.
- **Newer floods:** a real-looking first name with a random tag (`Marco-7fq2k`, not a call sign such as `Jan-pd0abc`) counts as a made-up name, and so does short unreadable text from a name Spam Guard does not know (**Treat unreadable random text as spam**, on by default).
- **Duplicate suppression** lets the first copy of a longer message through and holds back its repeats for a while. **Block repeats from** chooses whose: other names (default), the same name only, everyone, or everyone except known people and trusted names. With other names, a repeat under the first sender's own name that ends in more spaces than theirs is held back too: that is a copy someone else made, not a re-send. An OpenHop node cannot tell the two apart (it cuts those spaces off before its rules see the text), so there such a copy is only marked in chat. A caught repeat carries a Duplicate marker in chat; it is not a spam flag. The minimum message length is a setting (30 characters by default, 5 at the least). Removing a duplicate block by hand forgives the copies seen so far.
- **Spam, not opinions:** a text you block yourself (Block text, This is spam) only stops names Spam Guard does not know, needs at least 12 characters, and **This is spam** is refused for someone it knows. Every text block, and a repeater block that also stops known people, lasts at most a week, with one exception: a pattern you choose to keep.
- **Patterns** (Blocking by message text tab): a regular expression for spam without a fixed text, such as random characters. It is searched anywhere in the message, ignores case, and is at most 120 characters. New messages that match are marked as spam, and in Protect the repeater does not forward them.
  - It only affects names Spam Guard does not know.
  - **Try it** checks the stored messages of the last 7 days (the newest 20,000 at most) and shows how many match, how many are from known people, and examples. It saves nothing.
  - It is refused when it does not compile, could take long to check (a repeat inside a repeat, or more than two open-ended repeats such as `.*`), or matches an empty text.
  - When it matches stored messages of three or more known people, the page shows how many and asks first. **Block anyway** saves it: known people still pass, but ordinary chat from new names is held back too.
  - Spaces at the start or end of a pattern count, so ` {2,}$` finds messages that end in two or more spaces. An OpenHop node cuts those spaces off before its rules see the text, so there such a message is only marked in chat.
  - It covers one channel, or every channel where Spam Guard detects spam.
  - It lasts as long as automatic blocks, 7 days, or until you remove it. The last choice goes against the rule that text blocks end by themselves: it keeps stopping matching messages from names Spam Guard does not know for as long as it is there, so check now and then what it catches.
- **Big floods:** when at least 12 made-up names arrive within two minutes through at least 6 repeaters that normally carry ordinary chat, only known people get through for 15 minutes, each from the repeaters they are usually heard from (**Short automatic lockdown during a big flood**, on by default). It ends by itself, goes on only while the flood does, and lasts at most 2 hours a day in total. Someone who signs their messages (MCMP v3) with the key of a trusted contact also gets through from a new place. A lockdown you start yourself has no daily limit. A campaign block that keeps catching three known people heard from their usual repeater stops by itself, because that is ordinary chat.
- **Bots-only channels:** each protected channel has **Detect spam here** (on by default). Untick it on a channel where you only want listed bots blocked: Spam Guard then stops reading that channel, while **Block listed bots here** still gives it the bot list rule.

In chat:

- Flagged messages carry a Spam marker, and each channel message has **This is spam** / **Not spam**.
- **Hide spam** hides flagged messages and keeps them out of unread counts, mentions, push notifications and the unread summary. **Hide duplicates** hides the repeats that carry the Duplicate marker.
- A **repeater block** stops your repeater from passing messages on. It does not remove them from your own chat. Turn on **Mark what a repeater block catches as spam in chat** (Blocking by source repeater tab, off by default) and new messages it catches get the Spam marker too, so **Hide spam** hides them. Trusted names and allowed texts are not marked. A repeater carries messages from many people, so genuine ones can be hidden as well; they stay listed under **Possibly genuine, held**.

The page:

- **One tab per protection function:** Overview, Active blocks, Channels, Exceptions, Blocking by source repeater, Blocking by message text, Duplicate suppression and Sender names, so each function can be checked and switched off on its own. Each tab holds its own settings. **Long window (slow spam)** and **Automatic blocks last for** are used by several functions and show on each of those tabs as one shared value. Then Messages, Spam sources, Bot lists and Settings (profiles, evidence log, rules preview, resets). With an OpenHop radio there is also a **Policy** tab.
- **Long lists** have a heading with their count that folds the list away (remembered per browser) and show a first batch, with **Show more (N)** for the rest. **Active blocks** is grouped by kind (Repeaters, Routes, Texts, Messages containing all of, Patterns, Links, Lockdown); a kind without blocks is left out. The list of trusted contacts starts folded. On a narrow screen the buttons of a row sit under its text.
- **Exceptions:** the **Known people** list (search, **Add to Trusted names**, **Never trust**, **Forget**); **Trusted names**, your own list, kept through both resets; **Trusted contacts**, which trusts the names of your favorites, contacts pinned to the radio, and people you exchanged direct messages with, for as long as those messages are stored (it needs a message sent from this app, so after the update it counts once one was confirmed or you write again, and people written to only from another app on the same radio do not count; a contact you have only heard does not count; can be switched off; names can be faked); and **Never-trusted names**.
- **Switch to Protect by itself** (off by default, on the Overview): after a day with at least 10 spam messages it would have stopped, or three quiet days, it switches to Protect and says so in Activity. It waits for you after a **Not spam** on something it would block, or when more than 3 genuine-looking messages were held.
- **Evidence log and replay** (off by default): keeps every analysed message and your This is spam / Not spam answers for 1 to 30 days. Download it as JSON Lines, optionally scrambled (sender names and @mentions replaced by codes, channel names left out), or replay it against other settings to see what they would have caught, missed or wrongly held. A replay changes nothing. The log never holds a channel key.
- **Blocking a repeater yourself:** on the Blocking by source repeater tab, type a hash or choose a repeater from your contacts (**Choose from known repeaters**), or use **Block this repeater in Spam Guard** on a repeater's contact page. Before you confirm, the page shows the hash that will be blocked, the other known repeaters that share it, what the block holds back in the current mode and how long it lasts. It lasts as long as automatic blocks (**Automatic blocks last for**), at most 7 days when it also stops known people. While Spam Guard is off the contact page shows the action greyed out with a link to the page.
- **Hash length:** a route carries the first 1, 2 or 3 bytes of a repeater's key, as set on the sender's radio, and a block matches routes written with its own length only. This is the same in the app, in the host repeater rules and in the rules written to an OpenHop node.

  | Block | Catches | Misses |
  | --- | --- | --- |
  | 1 byte (`27`) | 1 byte routes through any repeater whose key starts with `27` (about 1 in 256 repeaters) | 2 and 3 byte routes, also through the same repeater |
  | 2 bytes (`27AB`) | 2 byte routes through repeaters starting `27AB` | 1 and 3 byte routes |
  | 3 bytes (`27AB11`) | 3 byte routes through repeaters starting `27AB11` | 1 and 2 byte routes |

  The page offers 2 bytes first, or the length the recent messages did carry when none of them had the 2 byte hash. Block each length you need.
- **Keeping it tidy:** a repeater block you add yourself can be limited to one protected channel. The held list, the recent messages list and single spam sources can be cleared. The spam sources list shows every route spam came in through in the last 7 days. Settings has two separate resets: one forgets everything that was learnt (blocks included), the other puts the settings back to a fresh install.

### Spam Guard on an OpenHop radio

An OpenHop node forwards on its own, so Protect writes the blocks into the node's policy through its API, as rules named `rtfm-spam:...` placed before and after your own rules.

- The end of a rule name says where its block came from: `(yours)`, `(duplicate)`, `(repeat)` or `(auto)`.
- Every drop rule also says `local_transmission` is not true, so Spam Guard never stops messages from the node's own companions (the one RTFM-EV is connected to included).
- Your own rules, objects and groups are passed through untouched. Nothing is written to a node that already has `spamguard:` rules.
- Before it writes pattern blocks, RTFM-EV checks that the node's version knows patterns. Releases and current development versions log nothing for this. An older development build can log `Policy validation failed: Rule 'rtfm-spam:support check, expected to fail' ...`, again at every check of the node. That line is harmless and not a mistake of yours: the check sends a broken pattern on purpose and saves nothing.
- It needs the API URL and token under OpenHop management, switches the node's policy engine on, checks the node every minute and puts its rules back if they were changed there.
- The rules are removed when you switch to Monitor, pause, switch Spam Guard off, connect another radio or shut RTFM-EV down: an OpenHop rule does not expire by itself.
- A private channel is only enforced on the node after you agree, per channel, to its key being copied into the node's policy file.
- In the packet feed each packet shows the policy rule that decides it, for example `Drop rule rtfm-spam:text:7440749b06 (yours)`, in red for a drop. This is worked out from a copy of the node's policy: an indication, the node itself decides. The rule is stored with the packet, so History shows it, can search and filter by rule, and exports it to CSV.
- With an OpenHop radio the Spam Guard page holds the node's policy editor (the **Policy** tab); Settings > OpenHop shows it only while Spam Guard is off.

Not tested against a real OpenHop node yet.

### Spam Guard profiles

A profile is a saved set of Spam Guard detection settings plus the mode (Monitor or Protect), on the Spam Guard page, Settings tab.

- **Save current as profile** stores what is in force now under a name.
- **Apply** shows every value that will change, old and new, and then puts the profile's values in place. A profile that switches to Protect asks for confirmation.
- The card shows the profile **in use**. When the settings changed since, it says "modified" and offers **Save to profile** and **Revert**.
- **Export** downloads a profile as a JSON file; **Import file** stores one. An imported profile is never applied by importing it.

A profile never holds the protected channels, channel keys, the exception lists, the pause or the evidence log settings, and applying one leaves those as they are. What a profile that switches to Protect does on air was not tested on a real repeater.

## Bot lists

A bot list names known bots: an exact sender name, with an optional public key and note. Lists live on the **Bot lists** tab of the Spam Guard page. They work without Spam Guard: with it switched off the page shows only that tab, reached through **Settings > Protection**, Bot lists, **Open bot lists**.

- **Enable a list** and its senders get a Bot marker in chat. Names are matched as they read (without characters that are not shown) and case-sensitively, so a person who uses the same name is marked too. **Never a bot** excepts a name on every list. **Block forwards** compares the name as it was sent.
- **Hide bots** (chat filter menu or the Bot lists tab) hides listed senders in chat and keeps them out of unread counts, mentions and notifications. Search still shows them.
- **Block forwards** (per list, off by default) stops this repeater relaying channel messages from the list's names. It works through Spam Guard in Protect mode, on protected channels that have **Block listed bots here** ticked (on by default). The line under the switch says whether it is active or what it waits for. Other repeaters still relay those messages, and they still arrive here.
- **Share a list** with **Export** (a JSON file). **Import file** stores such a file as a new list of your own, switched off, so you can read it first.
- **Subscribe** to a list by its https address. RTFM-EV shows the list before storing it, keeps it read-only and switched off until you enable it, and refreshes it once a day; names a refresh adds are held for your review. The host of the list sees your internet address on each refresh.
- **One list ships with RTFM-EV.** It is read-only and off until you enable it.
- **From chat**, a message's actions offer **Add to bot list** and, for a listed name, **Not a bot**.

A bot list does not change what this repeater forwards unless its Block forwards switch is on. That part is tested against the host repeater's engine and a stand-in for the OpenHop policy API, not on air.

## Hide by name pattern

For senders who change their name with every message (`Adriaan257`, `Adriaan502`), which blocking a name cannot catch. Add regular expressions under **Settings > Protection > Hide by name pattern**, one per line (at most 16), and turn on **Hide by name pattern** there or in the chat filter menu.

- A pattern that could take very long to check is refused when you save it: a repeat inside a repeat (`(a+)+`), a choice inside a repeat whose options overlap (`(a|aa)+`), or more than three open-ended repeats in a row (`.*.*.*.*`). The same applies to Spam Guard's name patterns and the host repeater's `matches` rules. Spam Guard's text patterns allow two. Repeating a group of any length, such as `(a+)\1`, counts as one more. A lookaround (`(?=...)`, `(?!...)`) counts together with the repeats that stand before it, so put it first where you can. Options that can match the same text (`(a|a)`) and long counts on a group (`(?:ab){60}`) add up as well.
- A pattern must match the whole name and ignores case: `Adriaan\d+` catches `Adriaan257`, but not `Adriaan` or `MijnAdriaan1`. Use `.*bot.*` to match part of a name.
- Matching incoming channel messages are hidden in chat and kept out of unread counts, mentions, notifications and unread summaries. They are not deleted, and your own messages are never hidden.
- Saving the list checks stored messages again, so a new pattern also hides older messages and a removed pattern brings them back.
- **Add the persona names** puts the six name families of the 2026 spam on the Dutch mesh in the list (`DeBaron`, `VluggeJapie`, `ClownBassie`, and `Robin`, `Adriaan` or `B2-` followed by a digit). Save to use them; **Remove the persona names** takes them out again. Anyone who really uses such a name is hidden too.
- It only hides messages here. They are still forwarded, and the raw packet feed and the chat window still show them.

## Hide malformed and sender clock ahead

**Hide malformed** in the chat filter menu hides channel messages of random characters and messages from a sender whose clock was never set. It also hides messages stamped too far after the time they were received (a sender clock running fast). Set how far under **Settings > Protection > Malformed: sender clock ahead** (minutes, default 60, 0 = off).

- Saving the limit checks stored messages again.
- **Malformed: short random text** (same place, off by default) also flags messages of 3 to 12 random characters, which the normal check often misses. It looks for at least two kinds of characters that do not belong together, for example letters of a script with symbols or invisible characters. Emoji, a greeting in one script and anything with an ordinary keyboard character are left alone. An unusual but genuine short message can still be flagged. Changing it checks stored messages again.
- With **Treat malformed messages as spam** on in Spam Guard, these messages count there too.
