from __future__ import annotations

import os
import plistlib
import re
import shutil
import stat
import subprocess
import sys
import tempfile
from pathlib import Path
from xml.etree import ElementTree as ET


class ServiceError(ValueError):
    pass


def _path() -> str:
    return os.pathsep.join(p for p in os.get_exec_path() if Path(p).is_absolute()) or os.defpath


def launch_agent(label: str, argv: list[str], path: str, log: Path, home: Path, *, bundle_id: str | None = None) -> bytes:
    return plistlib.dumps({
        "Label": label,
        "ProgramArguments": argv,
        "EnvironmentVariables": {"PATH": path},
        "WorkingDirectory": str(home),
        "RunAtLoad": True,
        "KeepAlive": {"SuccessfulExit": False},
        "ThrottleInterval": 10,
        "LimitLoadToSessionType": "Aqua",
        "StandardOutPath": str(log),
        "StandardErrorPath": str(log),
        "Umask": 0o077,
        **({"AssociatedBundleIdentifiers": [bundle_id]} if bundle_id else {}),
    })


def _systemd_quote(value: str, *, command: bool = False) -> str:
    if not value.isprintable() and value:
        raise ServiceError("Use printable paths for the service.")
    value = value.replace("\\", "\\\\").replace('"', '\\"').replace("%", "%%")
    if command:
        value = value.replace("$", "$$")
    return f'"{value}"'


def systemd_unit(argv: list[str], path: str, label: str) -> bytes:
    command = " ".join(_systemd_quote(arg, command=True) for arg in argv)
    description = "SwB" if label == "SwB" else f"SwB {label.lower()}"
    return f"""[Unit]
Description={description}

[Service]
Type=exec
ExecStart={command}
Environment={_systemd_quote(f'PATH={path}')}
WorkingDirectory=%h
UMask=0077
Restart=on-failure
RestartSec=5s

[Install]
WantedBy=default.target
""".encode()


def scheduled_task(sid: str, argv: list[str], home: Path, label: str) -> bytes:
    task = ET.Element("Task", version="1.2", xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task")
    trigger = ET.SubElement(ET.SubElement(task, "Triggers"), "LogonTrigger")
    ET.SubElement(trigger, "UserId").text = sid
    principal = ET.SubElement(ET.SubElement(task, "Principals"), "Principal", id=label)
    ET.SubElement(principal, "UserId").text = sid
    ET.SubElement(principal, "LogonType").text = "InteractiveToken"
    ET.SubElement(principal, "RunLevel").text = "LeastPrivilege"
    settings = ET.SubElement(task, "Settings")
    for key, value in {
        "MultipleInstancesPolicy": "IgnoreNew",
        "DisallowStartIfOnBatteries": "false",
        "StopIfGoingOnBatteries": "false",
        "StartWhenAvailable": "true",
        "ExecutionTimeLimit": "PT0S",
    }.items():
        ET.SubElement(settings, key).text = value
    restart = ET.SubElement(settings, "RestartOnFailure")
    ET.SubElement(restart, "Interval").text = "PT1M"
    ET.SubElement(restart, "Count").text = "999"
    action = ET.SubElement(ET.SubElement(task, "Actions", Context=label), "Exec")
    ET.SubElement(action, "Command").text = argv[0]
    ET.SubElement(action, "Arguments").text = subprocess.list2cmdline(argv[1:])
    ET.SubElement(action, "WorkingDirectory").text = str(home)
    return ET.tostring(task, encoding="utf-16", xml_declaration=True)


def _run(*argv: str) -> subprocess.CompletedProcess[str]:
    try:
        if os.name == "nt":
            system = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32"
            if argv[0] == "powershell.exe":
                system /= "WindowsPowerShell/v1.0"
            argv = (str(system / argv[0]), *argv[1:])
        elif not Path(argv[0]).is_absolute():
            executable = shutil.which(argv[0], path=_path())
            if executable is None:
                raise OSError
            argv = (executable, *argv[1:])
        return subprocess.run(
            argv, stdin=subprocess.DEVNULL, capture_output=True, encoding="utf-8", errors="replace", timeout=30,
        )
    except (OSError, subprocess.TimeoutExpired):
        raise ServiceError("Check access to the service manager.") from None


def _check(result: subprocess.CompletedProcess[str], message: str) -> None:
    if result.returncode:
        raise ServiceError(message)


def _write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        temporary = Path(stream.name)
        try:
            stream.write(data)
            stream.close()
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)


def private_log(path: Path, *, read: bool = False) -> int:
    if os.name == "nt" and path.is_symlink():
        raise ServiceError("Choose a private service log file.")
    flags = os.O_RDONLY if read else (os.O_WRONLY | os.O_APPEND | os.O_CREAT)
    flags |= getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    fd = os.open(path, flags, 0o600)
    info = os.fstat(fd)
    if (not stat.S_ISREG(info.st_mode) or
            (os.name != "nt" and (info.st_uid != os.getuid() or info.st_mode & 0o077 or info.st_nlink != 1))):
        os.close(fd)
        raise ServiceError("Choose a private service log file.")
    return fd


class Service:
    def __init__(self, name: str, *, label: str, command: str, working_dir: Path | None,
                 windows_task: Path, windows_log: Path) -> None:
        self.label = label
        self.command = command
        self.working_dir = working_dir
        self.home = Path.home()
        self.platform = sys.platform
        legacy = "switchboard" + name.removeprefix("swb") if name.startswith("swb") else None
        self.legacy_units: list[tuple[str, Path]] = []
        self.legacy_log: Path | None = None
        if self.platform == "darwin":
            self.name = f"one.swb.{name}"
            self.domain = f"gui/{os.getuid()}"
            self.target = f"{self.domain}/{self.name}"
            self.file = self.home / "Library" / "LaunchAgents" / f"{self.name}.plist"
            self.log = self.home / "Library" / "Logs" / "swb" / f"{name}.log"
            if legacy:
                self.legacy_units = [(label, self.file.with_name(f"{label}.plist"))
                                     for label in (f"one.{legacy.split('-', 1)[0]}.{legacy}", f"one.swb.{legacy}")]
                self.legacy_log = self.home / "Library" / "Logs" / "switchboard" / f"{legacy}.log"
        elif self.platform == "linux":
            self.name = f"{name}.service"
            config_home = Path(os.environ.get("XDG_CONFIG_HOME", ""))
            if not config_home.is_absolute():
                config_home = self.home / ".config"
            self.file = config_home / "systemd" / "user" / self.name
            if legacy:
                self.legacy_units = [(f"{legacy}.service", self.file.with_name(f"{legacy}.service"))]
        elif self.platform == "win32":
            identity = _run("whoami.exe", "/user", "/fo", "csv", "/nh")
            match = re.search(r'"(S-1-(?:[0-9]+-)*[0-9]+)"', identity.stdout)
            if identity.returncode or match is None:
                raise ServiceError("Check access to your Windows user account.")
            self.sid = match[1]
            self.name = f"{name}-{self.sid}"
            self.file = windows_task
            self.log = windows_log
        else:
            raise ServiceError("Use macOS, Linux or Windows to run the service.")

    def _python(self) -> Path:
        executable = Path(sys.executable)
        prefix = Path(sys.prefix)
        if (not executable.is_absolute() or "archive-v0" in prefix.parts
                or (".cache" in prefix.parts and "pipx" in prefix.parts)):
            raise ServiceError("Install a persistent swb command with uv tool install swb.one first.")
        if self.platform == "win32":
            executable = executable.with_name("pythonw.exe")
        if not executable.is_file():
            raise ServiceError("Install a persistent Python environment for the service.")
        return executable

    def _windows_state(self) -> str:
        result = _run(
            "powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
            "$ErrorActionPreference = 'Stop';"
            "$task = Get-ScheduledTask -TaskPath '\\' "
            f"| Where-Object TaskName -CEQ '{self.name}';"
            " if ($task) { $task.State.ToString() }",
        )
        _check(result, "Check access to the Windows service task.")
        return result.stdout.strip()

    def _launchd_state(self) -> str:
        result = _run("/bin/launchctl", "print", self.target)
        return result.stdout if result.returncode == 0 else ""

    def _linux_ready(self) -> None:
        _check(_run("systemctl", "--user", "show", "--property=Version", "--value"),
               "Start a systemd user session to manage the service.")

    def _running(self) -> bool:
        if self.platform == "darwin":
            return bool(re.search(r"(?m)^\s*state = running$", self._launchd_state()))
        if self.platform == "linux":
            return _run("systemctl", "--user", "is-active", "--quiet", self.name).returncode == 0
        return self._windows_state() == "Running"

    def status(self) -> None:
        installed = bool(self._windows_state()) if self.platform == "win32" else self.file.is_file()
        print("Service installed" if installed else "Service absent")
        print("Service running" if installed and self._running() else "Service stopped")

    def _migrate(self) -> None:
        for name, file in self.legacy_units:
            if not file.is_file():
                continue
            if self.platform == "darwin":
                target = f"{self.domain}/{name}"
                if _run("/bin/launchctl", "print", target).returncode == 0:
                    _check(_run("/bin/launchctl", "bootout", target), "Check permission to stop the old launchd service.")
                file.unlink()
            else:
                _check(_run("systemctl", "--user", "disable", "--now", name), "Check permission to disable the old systemd service.")
                file.unlink()
                _check(_run("systemctl", "--user", "daemon-reload"), "Check permission to reload the systemd user units.")
            print(f"Replaced the old {name} service with {self.name}.")

    def install(self, argv: list[str], *, restart: bool = False, bundle_id: str | None = None) -> None:
        if self.platform == "linux":
            self._linux_ready()
        self._migrate()
        if self.platform == "linux":
            definition = systemd_unit(argv, _path(), self.label)
        elif self.platform == "darwin":
            self.log.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            os.close(private_log(self.log))
            definition = launch_agent(self.name, argv, _path(), self.log, self.working_dir or self.home, bundle_id=bundle_id)
        else:
            definition = scheduled_task(self.sid, [*argv, str(self.log)], self.working_dir or self.home, self.label)
        previous = self.file.read_bytes() if self.file.is_file() else None
        changed = previous != definition
        if previous is not None and (changed or restart):
            self.stop()
        if changed:
            _write(self.file, definition)
        if self.platform == "linux":
            if changed:
                _check(_run("systemctl", "--user", "daemon-reload"), "Check access to the systemd service unit.")
            _check(_run("systemctl", "--user", "enable", "--now", self.name), "Check the systemd service settings.")
        else:
            if self.platform == "win32" and (changed or not self._windows_state()):
                _check(_run("schtasks.exe", "/create", "/tn", self.name, "/xml", str(self.file), "/f"),
                       "Check permission to install the Windows service task.")
            self._start()
        print(f"{self.label} service installed.")

    def check_login(self) -> None:
        if self.platform == "darwin":
            _check(_run("/bin/launchctl", "print", self.domain), "Sign in to macOS to install the service.")

    def start(self) -> None:
        self._start()

    def _start(self) -> None:
        if not self.file.is_file():
            raise ServiceError(f"Run {self.command} install first.")
        if self.platform == "darwin":
            loaded = self._launchd_state()
            if not loaded:
                result = _run("/bin/launchctl", "bootstrap", self.domain, str(self.file))
            elif not re.search(r"(?m)^\s*state = running$", loaded):
                result = _run("/bin/launchctl", "kickstart", self.target)
            else:
                return
            _check(result, "Check the launchd service settings.")
        elif self.platform == "linux":
            self._linux_ready()
            _check(_run("systemctl", "--user", "start", self.name), "Check the systemd service settings.")
        elif not self._running():
            _check(_run("schtasks.exe", "/run", "/tn", self.name), "Check the Windows service task settings.")

    def stop(self) -> None:
        if self.platform == "darwin" and self._launchd_state():
            _check(_run("/bin/launchctl", "bootout", self.target), "Check permission to stop the launchd service.")
        elif self.platform == "linux" and self.file.is_file():
            self._linux_ready()
            _check(_run("systemctl", "--user", "stop", self.name), "Check permission to stop the systemd service.")
        elif self.platform == "win32" and self._running():
            result = _run("schtasks.exe", "/end", "/tn", self.name)
            if result.returncode and self._running():
                _check(result, "Check permission to stop the Windows service task.")

    def uninstall(self) -> None:
        if self.platform == "linux" and self.file.is_file():
            self._linux_ready()
            _check(_run("systemctl", "--user", "disable", "--now", self.name), "Check permission to disable the systemd service.")
            self.file.unlink()
            _check(_run("systemctl", "--user", "daemon-reload"), "Check permission to reload the systemd user units.")
        elif self.platform != "linux":
            self.stop()
            if self.platform == "win32" and self._windows_state():
                _check(_run("schtasks.exe", "/delete", "/tn", self.name, "/f"), "Check permission to remove the Windows service task.")
            self.file.unlink(missing_ok=True)
        print(f"{self.label} service removed.")

    def logs(self) -> None:
        if self.platform == "linux":
            result = _run("journalctl", "--user", "--unit", self.name, "--no-pager", "--lines", "100", "--output", "cat")
            _check(result, "Check access to the systemd journal.")
            output = result.stdout
            if not output.strip() and self.legacy_units:
                legacy = _run("journalctl", "--user", "--unit", self.legacy_units[0][0], "--no-pager", "--lines", "100",
                              "--output", "cat")
                output = legacy.stdout if legacy.returncode == 0 else ""
        else:
            log = self.log
            if self.legacy_log is not None and not log.exists() and self.legacy_log.exists():
                log = self.legacy_log
            try:
                with os.fdopen(private_log(log, read=True), "rb") as stream:
                    size = os.fstat(stream.fileno()).st_size
                    stream.seek(max(0, size - 65_536))
                    output = stream.read(65_536).decode("utf-8", "replace")
            except FileNotFoundError:
                output = ""
        print(output.rstrip() or f"The {self.label} service log is empty.")
