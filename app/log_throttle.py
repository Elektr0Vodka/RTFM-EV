"""Rate limit for log lines that one received packet can cause.

A line written per packet grows the log with the traffic on air. ``ThrottledLog``
lets the first ``burst`` lines of a window through and counts the rest; the first
line of the next window says how many were left out.
"""

import logging
import time


class ThrottledLog:
    def __init__(
        self,
        logger: logging.Logger,
        *,
        burst: int = 5,
        window_seconds: float = 60.0,
        level: int = logging.WARNING,
    ) -> None:
        self._logger = logger
        self._burst = burst
        self._window = window_seconds
        self._level = level
        self._window_start = 0.0
        self._emitted = 0
        self._suppressed = 0

    def log(self, msg: str, *args: object) -> bool:
        """Write the line unless this window is used up. True when written.

        A left-out line goes to DEBUG, so a debug log still has every one.
        """
        now = time.monotonic()
        if now - self._window_start >= self._window:
            if self._suppressed:
                self._logger.log(
                    self._level,
                    "%d similar lines were left out in the last %d s",
                    self._suppressed,
                    int(self._window),
                )
            self._window_start = now
            self._emitted = 0
            self._suppressed = 0
        if self._emitted < self._burst:
            self._emitted += 1
            self._logger.log(self._level, msg, *args)
            return True
        self._suppressed += 1
        self._logger.debug(msg, *args)
        return False

    def reset(self) -> None:
        """Start a fresh window (tests)."""
        self._window_start = 0.0
        self._emitted = 0
        self._suppressed = 0
