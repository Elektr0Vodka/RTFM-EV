"""Automatic event sources of the Event log (plan 49 phase 3).

Each source reads what this install already keeps and returns events: no radio
command, no network. The one exception is the optional spam site importer, which
downloads a data file from an address the user typed
(``app/services/spam_site_fetch.py``). Nothing is ever sent over the radio.
``app/services/event_collector.py`` runs the sources the user switched on.
"""
