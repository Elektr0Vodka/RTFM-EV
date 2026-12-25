"""The image's start command: exit code after a clean stop (app/serve.py)."""

import os
import signal
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent

TINY_APP = """
async def app(scope, receive, send):
    assert scope["type"] == "lifespan"
    await receive()
    await send({"type": "lifespan.startup.complete"})
    await receive()
    print("clean shutdown", flush=True)
    await send({"type": "lifespan.shutdown.complete"})
"""


def _start_and_stop(tmp_path: Path, extra_env: dict[str, str]) -> tuple[int, str]:
    """Serve a tiny app the way the image does, send SIGTERM, return exit code and output."""
    (tmp_path / "tiny_app.py").write_text(TINY_APP, encoding="utf-8")
    env = {k: v for k, v in os.environ.items() if not k.startswith("MESHCORE_")}
    env |= {"PYTHONPATH": str(ROOT), "MESHCORE_DATABASE_PATH": str(tmp_path / "x.db"), **extra_env}
    process = subprocess.Popen(
        [sys.executable, "-m", "app.serve", "tiny_app:app", "--host", "127.0.0.1", "--port", "0"],
        cwd=tmp_path,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    assert process.stdout is not None
    lines: list[str] = []
    try:
        for line in process.stdout:
            lines.append(line)
            if "Uvicorn running on" in line:
                process.send_signal(signal.SIGTERM)
                break
        rest, _ = process.communicate(timeout=30)
    finally:
        if process.poll() is None:
            process.kill()
    return process.returncode, "".join(lines) + rest


@pytest.mark.skipif(sys.platform == "win32", reason="POSIX signals")
class TestExitCodeAfterSigterm:
    def test_add_on_mode_exits_with_zero(self, tmp_path):
        # Home Assistant shows the add-on as "error" for any other code.
        code, output = _start_and_stop(tmp_path, {"MESHCORE_HA_ADDON": "true"})
        assert "clean shutdown" in output
        assert code == 0, output

    def test_other_installs_keep_the_signal_exit(self, tmp_path):
        code, output = _start_and_stop(tmp_path, {})
        assert "clean shutdown" in output
        assert code == -signal.SIGTERM, output


def test_image_starts_through_app_serve():
    dockerfile = (ROOT / "Dockerfile").read_text(encoding="utf-8")
    assert '"python", "-m", "app.serve", "app.asgi:app"' in dockerfile
