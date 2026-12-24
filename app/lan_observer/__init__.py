"""LAN observers: reading what nodes on the user's own network report over MQTT.

RTFM-EV subscribes to a broker on the user's own network and reads the status and
settings reports of the nodes on the list (``service.py``, one handler per
message). Packets are not read yet. What a LAN observer heard is shown in this app and NEVER leaves it again. It is not
transmitted, not forwarded by the host repeater, and not sent to a broker,
webhook, push service, phone app or another node. There is no setting for that.

Rules for code in this package and in its router (``app/routers/lan_observers.py``):

1. Handle every incoming message inside ``handling_lan_data()``
   (``app/outbound_guard.py``). Every way out of the app then refuses with
   ``LanDataRefused``. Catch that one where the handling of a message starts, and
   nowhere deeper. Start long-running tasks of other parts of the app outside the
   block: a task keeps the marker for as long as it lives.
2. Never call ``process_raw_packet`` or ``broadcast_event``, and never write a
   contact, message or raw packet. Updates go to the browser with
   ``ws_manager.broadcast`` and event names of their own.
3. Keep the data in tables of its own, all named ``lan_*``, with no foreign key to
   another table. No other part of the app reads them.
4. Give records ``data_source = DataSource.LAN_OBSERVER`` and no conversion to the
   message, contact or raw packet models.
5. Only subscribe to the broker: no publish, no last will.

``tests/test_lan_observer_imports.py`` checks rules 2, 3 and 5 with allowlists:
what this package may import, and who may import this package.
"""
