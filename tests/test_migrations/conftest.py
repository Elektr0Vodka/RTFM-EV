# Updated automatically when a new migration is added.  Migration tests that
# run ``run_migrations`` to completion assert ``get_version == LATEST`` and
# ``applied == LATEST - starting_version`` so only this constant needs to
# change, not every individual assertion.
#
# Branches built in parallel each get their own number, so a branch can miss the
# numbers of the others until they merge. ``LATEST - start`` therefore counts the
# migrations this checkout ships above ``start`` instead of subtracting.
import pkgutil
import re

import app.migrations


class _LatestSchemaVersion(int):
    def __sub__(self, start: int) -> int:
        numbers = (
            int(match.group(1))
            for module in pkgutil.iter_modules(app.migrations.__path__)
            if (match := re.match(r"_(\d+)_", module.name))
        )
        return sum(1 for number in numbers if number > start)


LATEST_SCHEMA_VERSION = _LatestSchemaVersion(196)
