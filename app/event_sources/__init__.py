"""Automatic event sources of the Event log (plan 49 phase 3).

Each source reads what this install already keeps and returns events. Nothing
here sends anything: no radio command, no network. ``app/services/event_collector.py``
runs the sources the user switched on.
"""
