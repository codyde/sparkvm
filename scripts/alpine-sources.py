"""Archive exact aports recipes and their SHA-512-verified distfiles."""
import concurrent.futures
import hashlib
from pathlib import Path
import re
import subprocess
import sys
import tarfile

manifest, output, repo = map(Path, sys.argv[1:])
packages = {tuple(line.split("\t")[2:4]) for line in manifest.read_text().splitlines()}
git = ["git", "-C", repo]
if not repo.exists():
    subprocess.run(["git", "clone", "--depth=1", "--no-checkout", "-b", "3.22-stable",
                    "https://github.com/alpinelinux/aports.git", repo], check=True)
missing = []
for name, commit in packages:
    if not re.fullmatch(r"[a-z0-9][a-z0-9+.-]*", name) or not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError(name)
    if subprocess.run(git + ["cat-file", "-e", commit], stderr=subprocess.DEVNULL).returncode:
        missing.append(commit)
if missing:
    subprocess.run(git + ["fetch", "--depth=1", "origin", *missing], check=True)


def collect(item):
    name, commit = item
    dest = output / name
    dest.mkdir(parents=True, exist_ok=True)
    with subprocess.Popen(git + ["archive", f"{commit}:main/{name}"], stdout=subprocess.PIPE) as proc:
        with tarfile.open(fileobj=proc.stdout, mode="r|") as tar:
            tar.extractall(dest, filter="data")
        if proc.wait():
            raise ValueError(name)
    recipe = (dest / "APKBUILD").read_text()
    files = re.findall(r"([0-9a-f]{128})\s+([^\s\"]+)", recipe)
    if not files and name != "alpine-base":
        raise ValueError(name)
    for sha, file in files:
        if Path(file).name != file:
            raise ValueError(file)
        path = dest / file
        if not path.exists():
            subprocess.run(["curl", "-fsSL", "--retry", "2", "-o", path,
                            f"https://distfiles.alpinelinux.org/distfiles/v3.22/{file}"], check=True)
        with path.open("rb") as stream:
            if hashlib.file_digest(stream, "sha512").hexdigest() != sha:
                raise ValueError(path)


with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
    list(pool.map(collect, sorted(packages)))
print(f"{len(packages)} Alpine source packages verified")
