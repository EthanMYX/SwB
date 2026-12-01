from __future__ import annotations

import argparse
import hashlib
import os
import sys
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

from ..service import Service as SystemService
from ..service import ServiceError, private_log
from . import macos_app, runtime
from .state import CompanionError, CompanionState, state_path


class Service(SystemService):
    def __init__(self, config: Path) -> None:
        self.config = Path(os.path.abspath(config))
        default = Path(os.path.abspath(state_path(use_override=False)))
        name = "swb-companion"
        if self.config != default:
            name += "-" + hashlib.sha256(os.fsencode(self.config.parent)).hexdigest()[:16]
        super().__init__(name, label="Companion", command="swb companion service", working_dir=None,
                         windows_task=self.config.parent / "companion-task.xml",
                         windows_log=self.config.parent / "companion.log")

    def _require_available(self, state: CompanionState) -> None:
        if runtime.status(self.config, state.companion_id)[0] and not self._running():
            raise CompanionError("Stop the foreground companion before starting the service.")

    def install(self, state: CompanionState) -> None:
        self._require_available(state)
        executable = self._python()
        config = str(self.config.parent)
        argv = [str(executable), "-E", "-P", "-u", "-m", "switchboard.companion.service", config]
        app_changed = False
        bundle_id = None
        self.check_login()
        if self.platform == "darwin" and (installed := macos_app.install_app()):
            helper, app_changed = installed
            argv = [str(helper), str(executable), config]
            bundle_id = macos_app.BUNDLE_ID
        super().install(argv, restart=app_changed, bundle_id=bundle_id)

    def start(self, state: CompanionState) -> None:
        self._require_available(state)
        super().start()


def command(action: str, path: Path, state: CompanionState | None) -> None:
    service = Service(path)
    if action in ("install", "start"):
        if state is None:
            raise CompanionError("Pair this device with swb companion connect first.")
        if action == "install":
            service.install(state)
        else:
            service.start(state)
            print("Companion service started.")
    elif action == "stop":
        service.stop()
        print("Companion service stopped.")
    elif action == "uninstall":
        service.uninstall()
    elif action == "logs":
        service.logs()
    else:
        service.status()


def main() -> None:
    from .commands import run

    os.environ["SWB_COMPANION_HOME"] = sys.argv[1]
    def start() -> None:
        try:
            run(argparse.Namespace(companion_action="run", background=True), lambda _: "")
        except (CompanionError, ServiceError, OSError) as error:
            print(f"SwB companion: {error}", file=sys.stderr, flush=True)
            raise SystemExit(1) from None
        except Exception:
            print("The companion service failed.", file=sys.stderr, flush=True)
            raise SystemExit(1) from None

    if len(sys.argv) > 2:
        with os.fdopen(private_log(Path(sys.argv[2])), "a", encoding="utf-8", buffering=1) as log:
            with redirect_stdout(log), redirect_stderr(log):
                start()
    else:
        start()


if __name__ == "__main__":
    main()
