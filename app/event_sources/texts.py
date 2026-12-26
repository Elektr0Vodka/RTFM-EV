"""Titles and notes of automatic events, in the language the source was switched on in.

They are stored text, the user's to change, so they are written once here and
not translated by the browser. They say what was seen, never what a filter or a
block does not catch.
"""

LANGUAGES = ("en", "nl", "de")

_TEXTS: dict[str, tuple[str, str, str]] = {
    "firmware": (
        "Firmware {old} to {new}",
        "Firmware {old} naar {new}",
        "Firmware {old} auf {new}",
    ),
    "radio_settings": (
        "Radio settings: {changes}",
        "Radio-instellingen: {changes}",
        "Funkeinstellungen: {changes}",
    ),
    "change": ("{old} to {new}", "{old} naar {new}", "{old} auf {new}"),
    "app_update": (
        "RTFM-EV updated to {new}",
        "RTFM-EV bijgewerkt naar {new}",
        "RTFM-EV aktualisiert auf {new}",
    ),
    "radio_added": (
        "Radio added: {name}",
        "Radio toegevoegd: {name}",
        "Funkgerät hinzugefügt: {name}",
    ),
    "radio_replaced": (
        "Radio replaced: {old} by {name}",
        "Radio vervangen: {old} door {name}",
        "Funkgerät ersetzt: {old} durch {name}",
    ),
    "lockdown": ("Spam Guard lockdown", "Spam Guard lockdown", "Spam Guard Lockdown"),
    "host_repeater": (
        "Host repeater armed",
        "Host-repeater ingeschakeld",
        "Host-Repeater scharfgeschaltet",
    ),
    "spam_new_nodes": (
        "Burst of new nodes seen",
        "Golf van nieuwe nodes gezien",
        "Welle neuer Nodes gesehen",
    ),
    "spam_packet_flood": ("Packet spike seen", "Piek in pakketten gezien", "Paketspitze gesehen"),
    "spam_direct_flood": (
        "Direct message flood seen",
        "Vloed van directe berichten gezien",
        "Flut von Direktnachrichten gesehen",
    ),
    "spam_copies": ("Copy wave seen", "Golf van kopieën gezien", "Welle von Kopien gesehen"),
    "spam_chatter": ("Chatter wave seen", "Golf van praatspam gezien", "Plauderwelle gesehen"),
    "spam_forged_path": (
        "Forged path starts seen",
        "Vervalste padbeginnen gezien",
        "Gefälschte Pfadanfänge gesehen",
    ),
    "seen_at": (
        "Time the app saw it; the change itself may be earlier.",
        "Tijdstip waarop de app het zag; de wijziging zelf kan eerder zijn.",
        "Zeitpunkt, zu dem die App es sah; die Änderung selbst kann früher sein.",
    ),
    "peak_packets": (
        "Peak {peak} packets in an hour; marked from {level}.",
        "Piek {peak} pakketten in een uur; gemarkeerd vanaf {level}.",
        "Spitze {peak} Pakete in einer Stunde; markiert ab {level}.",
    ),
    "peak_spike": (
        "Peak {peak} packets in an hour; marked from {level}. Request polling counts too.",
        "Piek {peak} pakketten in een uur; gemarkeerd vanaf {level}. Request-polling telt mee.",
        "Spitze {peak} Pakete in einer Stunde; markiert ab {level}. Request-Polling zählt mit.",
    ),
    "peak_nodes": (
        "Peak {peak} new nodes in an hour; marked from {level}.",
        "Piek {peak} nieuwe nodes in een uur; gemarkeerd vanaf {level}.",
        "Spitze {peak} neue Nodes in einer Stunde; markiert ab {level}.",
    ),
    "peak_messages": (
        "Peak {peak} messages in an hour; marked from {level}.",
        "Piek {peak} berichten in een uur; gemarkeerd vanaf {level}.",
        "Spitze {peak} Nachrichten in einer Stunde; markiert ab {level}.",
    ),
    "peak_names": (
        "Peak {peak} sender names caught in an hour; marked from {level}.",
        "Piek {peak} afzendernamen tegengehouden in een uur; gemarkeerd vanaf {level}.",
        "Spitze {peak} abgefangene Absendernamen in einer Stunde; markiert ab {level}.",
    ),
    "spam_site_packet_flood": (
        "Packet spike (spam site)",
        "Piek in pakketten (spamsite)",
        "Paketspitze (Spam-Website)",
    ),
    "spam_site_packet_flood_note": (
        "{count} spike hours, {packets} one-byte flood packets on those days.",
        "{count} piekuren, {packets} floodpakketten met één byte op die dagen.",
        "{count} Spitzenstunden, {packets} Flood-Pakete mit einem Byte an diesen Tagen.",
    ),
    "spam_site_direct_flood": (
        "Direct message flood (spam site)",
        "Vloed van directe berichten (spamsite)",
        "Flut von Direktnachrichten (Spam-Website)",
    ),
    "spam_site_direct_flood_note": (
        "{count} flooded direct messages.",
        "{count} directe berichten via flood.",
        "{count} geflutete Direktnachrichten.",
    ),
    "spam_site_copies": (
        "Copy wave (spam site)",
        "Golf van kopieën (spamsite)",
        "Welle von Kopien (Spam-Website)",
    ),
    "spam_site_copies_note": (
        "{count} copies of messages.",
        "{count} kopieën van berichten.",
        "{count} Kopien von Nachrichten.",
    ),
    "spam_site_chatter": (
        "Chatter wave (spam site)",
        "Golf van praatspam (spamsite)",
        "Plauderwelle (Spam-Website)",
    ),
    "spam_site_chatter_note": (
        "{count} messages.",
        "{count} berichten.",
        "{count} Nachrichten.",
    ),
    "spam_site_new_nodes": (
        "Burst of new nodes (spam site)",
        "Golf van nieuwe nodes (spamsite)",
        "Welle neuer Nodes (Spam-Website)",
    ),
    "spam_site_new_nodes_note": (
        "{count} adverts from made-up nodes.",
        "{count} adverts van verzonnen nodes.",
        "{count} Adverts von erfundenen Nodes.",
    ),
    "spam_site_days": (
        "Whole days in UTC, as the spam site counted them.",
        "Hele dagen in UTC, zoals de spamsite ze telde.",
        "Ganze Tage in UTC, wie die Spam-Website sie gezählt hat.",
    ),
}


def text(key: str, lang: str, **values: object) -> str:
    index = LANGUAGES.index(lang) if lang in LANGUAGES else 0
    return _TEXTS[key][index].format(**values)
