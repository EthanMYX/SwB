import shutil
from pathlib import Path

from setuptools import setup
from setuptools.command.bdist_wheel import bdist_wheel
from setuptools.command.build_py import build_py
from setuptools.command.sdist import sdist


PLUGINS = ("antigravity", "openclaw")


def require_web_build() -> None:
    if not Path(__file__).with_name("src").joinpath("switchboard/static/app/index.html").is_file():
        raise SystemExit("Build the web UI with npm run build --prefix web before packaging SwB.")


class Wheel(bdist_wheel):
    def run(self) -> None:
        require_web_build()
        super().run()


class BuildPy(build_py):
    def run(self) -> None:
        super().run()
        version = self.distribution.metadata.version
        Path(self.build_lib, "switchboard", "_project_version.txt").write_text(f"{version}\n", encoding="utf-8")
        for name in PLUGINS:
            source = Path(__file__).with_name("integrations") / name
            if not source.is_dir():
                raise SystemExit(f"Add integrations/{name} before packaging SwB.")
            shutil.copytree(source, Path(self.build_lib, "switchboard", "plugins", name), dirs_exist_ok=True,
                            ignore=shutil.ignore_patterns("node_modules", "dist", "test", "*.test.*"))


class SourceDist(sdist):
    def run(self) -> None:
        require_web_build()
        super().run()


setup(cmdclass={"bdist_wheel": Wheel, "build_py": BuildPy, "sdist": SourceDist})
