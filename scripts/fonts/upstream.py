"""Reads single files from git repositories at a fixed commit. Runs nothing it finds there."""

import hashlib
import os
import subprocess
from pathlib import Path

ENV = dict(os.environ, GIT_TERMINAL_PROMPT="0", GIT_LFS_SKIP_SMUDGE="1", LC_ALL="C.UTF-8")
# A clone could bring hooks, and a private password must never go to a host.
SAFE = ["git", "-c", "core.hooksPath=/dev/null", "-c", "credential.helper="]


def git(*args: str) -> bytes:
    done = subprocess.run([*SAFE, *args], capture_output=True, env=ENV)
    if done.returncode:
        raise RuntimeError(f"git {' '.join(args)}: {done.stderr.decode(errors='replace')[-300:]}")
    return done.stdout


class Upstream:
    """Clones without file contents. Git fetches a file the first time it is read."""

    def __init__(self, work: Path):
        self.clones = work / "repos"
        self.ready: set[tuple[str, str]] = set()

    def read(self, repository: str, commit: str, path: str, sha256: str) -> bytes:
        folder = self.clones / repository.removeprefix("https://")
        if (repository, commit) not in self.ready:
            self.prepare(repository, commit, folder)
            self.ready.add((repository, commit))
        data = git("-C", str(folder), "cat-file", "blob", f"{commit}:{path}")
        found = hashlib.sha256(data).hexdigest()
        if found != sha256:
            raise RuntimeError(f"{repository} {path}: hash is {found}, reviewed was {sha256}")
        return data

    def prepare(self, repository: str, commit: str, folder: Path) -> None:
        if not (folder / ".git").is_dir():
            folder.parent.mkdir(parents=True, exist_ok=True)
            lazy = ["--depth", "1", "--filter=blob:none", "--no-checkout"]
            git("clone", "-q", *lazy, repository, str(folder))
        try:
            git("-C", str(folder), "cat-file", "-e", f"{commit}^{{commit}}")
        except RuntimeError:
            shallow = ["--depth", "1", "--filter=blob:none"]
            git("-C", str(folder), "fetch", "-q", *shallow, "origin", commit)
