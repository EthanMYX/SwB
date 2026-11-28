from __future__ import annotations

import hashlib
import os
import sys
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

from .service import Service, ServiceError, private_log


def command(action: str, base: Path, *, explicit: bool, tunnel: str | None) -> None:
    instance_id = hashlib.sha256(os.fsencode(os.path.normcase(base))).hexdigest()[:16]
    name = f"swb-instance-{instance_id}"
    service = Service(name, label="SwB", command="swb service", working_dir=base,
                      windows_task=base / f".{name}.xml", windows_log=base / f".{name}.log")
    if action == "install":
        if not base.is_dir():
            raise ServiceError("Choose an existing instance directory.")
        argv = [str(service._python()), "-E", "-P", "-u", "-m", "switchboard.instance_service", str(base), "up"]
        if explicit:
            argv.extend(("--dir", str(base)))
        if tunnel:
            argv.extend(("--tunnel", tunnel))
        service.check_login()
        service.install(argv)
    else:
        getattr(service, action)()
        if action in ("start", "stop"):
            print("SwB service started." if action == "start" else "SwB service stopped.")


def main() -> None:
    directory, *args = sys.argv[1:]
    os.chdir(directory)

    def run() -> None:
        from .cli import main as cli

        cli(args, background=True)

    if sys.platform == "win32":
        with os.fdopen(private_log(Path(args.pop())), "a", encoding="utf-8", buffering=1) as log:
            with redirect_stdout(log), redirect_stderr(log):
                run()
    else:
        run()


if __name__ == "__main__":
    main()
