"""MESHCORE_ACCESS_LOG quiets uvicorn access lines; the default keeps them all."""

import logging

import pytest

import app.config as config_module
from app.config import Settings, setup_logging


def _record(method: str, status: int) -> logging.LogRecord:
    # Same message and args shape as uvicorn's h11/httptools access log call.
    return logging.LogRecord(
        "uvicorn.access",
        logging.INFO,
        __file__,
        1,
        '%s - "%s %s HTTP/%s" %d',
        ("127.0.0.1:5000", method, "/api/health", "1.1", status),
        None,
    )


@pytest.fixture
def access_logger(monkeypatch):
    def configure(mode: str) -> logging.Logger:
        monkeypatch.setattr(config_module.settings, "access_log", mode)
        setup_logging()
        return logging.getLogger("uvicorn.access")

    yield configure
    monkeypatch.setattr(config_module.settings, "access_log", "all")
    setup_logging()


def test_default_is_all():
    assert Settings().access_log == "all"


def test_env_var_is_read(monkeypatch):
    monkeypatch.setenv("MESHCORE_ACCESS_LOG", "quiet")
    assert Settings().access_log == "quiet"


def test_all_keeps_every_line(access_logger):
    logger = access_logger("all")
    assert logger.filter(_record("GET", 200))
    assert logger.filter(_record("POST", 200))


def test_quiet_drops_successful_gets_only(access_logger):
    logger = access_logger("quiet")
    assert not logger.filter(_record("GET", 200))
    assert not logger.filter(_record("HEAD", 304))
    assert logger.filter(_record("GET", 404))
    assert logger.filter(_record("GET", 500))
    assert logger.filter(_record("POST", 200))
    assert logger.filter(_record("DELETE", 204))


def test_off_drops_everything(access_logger):
    logger = access_logger("off")
    assert not logger.filter(_record("POST", 500))


def test_setup_twice_does_not_stack_filters(access_logger):
    access_logger("quiet")
    logger = access_logger("all")
    assert logger.filter(_record("GET", 200))
