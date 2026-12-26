## Update 2026-12-26 (follow-ups)

Branch: `fix/security-followups`. No migration.

### Map

- Switching **Trackers sent without a key** off takes those trackers off an open map at once; before, they stayed until the map read the trackers again.
- With trails on, tracker fixes without a key have a share of their own (at most 1000 of the 5000 fixes a request returns), so they do not shorten the trails of trackers on a channel.

### Mesh Health and repeaters

- The check that corrects an advert's time against this server's clock now counts only nodes known for more than a day, like the clock note and the automatic clock setting.
- The text under **Set this repeater's clock when it runs behind** and the docs say which nodes count.

### Channel finder

- Learn from chat counts at most 5000 different `#channel` names; names already counted keep counting. A name that came by in a full hour and again in a later hour is taken in the later one.

### Spam Guard and contacts

- Known people by relationship now needs a direct message sent from this app, like the places on the radio. After the update a contact counts once a direct message to them from this app was confirmed, or once you write again; people you wrote to only from another app on the same radio do not count.
- Choosing the contacts for the radio reads the direct messages once instead of twice.

Checked in the tests; not tried on a real radio or in a browser.
