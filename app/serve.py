"""Start command of the container image: uvicorn, with exit code 0 as an add-on.

``python -m app.serve <uvicorn arguments>`` takes the same arguments as the
``uvicorn`` command. After a clean shutdown uvicorn puts the earlier signal
handlers back and raises the signal it got once more, so with Python's default
handler the process ends as "killed by SIGTERM" (143). That is the usual answer
for ``docker stop``, but Home Assistant shows such an add-on as ``error``. In
add-on mode a handler that exits with 0 is therefore in place before uvicorn
starts. Every other install keeps uvicorn's behavior.
"""

import signal
import sys
from types import FrameType

from uvicorn.main import main as uvicorn_main

from app.config import settings


def _exit_ok(_signum: int, _frame: FrameType | None) -> None:
    sys.exit(0)


def main() -> None:
    if settings.ha_addon:
        signal.signal(signal.SIGTERM, _exit_ok)
    uvicorn_main()


if __name__ == "__main__":
    main()
