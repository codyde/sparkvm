"""Collect exact source packages for a released guest. Python 3.11+, curl."""
import concurrent.futures
import hashlib
import json
import pathlib
import re
import subprocess
import sys
import urllib.parse

manifest, output = map(pathlib.Path, sys.argv[1:])
ubuntu = manifest.name == "ubuntu-packages.tsv"
packages = {tuple(line.split("\t")[2:]) for line in manifest.read_text().splitlines()}


def fetch(url, path):
    temp = path.with_suffix(path.suffix + ".part")
    subprocess.run(["curl", "--retry", "3", "-fsSL", "--max-time", "300",
                    "-o", temp, url], check=True, stderr=subprocess.PIPE)
    temp.replace(path)


def digest(path, algorithm):
    with path.open("rb") as f:
        return hashlib.file_digest(f, algorithm).hexdigest()


def collect(package):
    name, version = package
    assert re.fullmatch(r"[a-z0-9][a-z0-9+.-]*", name)
    assert re.fullmatch(r"[a-zA-Z0-9:.+~-]+", version)
    dest = output / name
    dest.mkdir(parents=True, exist_ok=True)
    dsc = dest / f"{name}_{version.split(':')[-1]}.dsc"
    prefix = name[:4] if name.startswith("lib") else name[0]
    pool = f"https://deb.debian.org/debian/pool/main/{prefix}/{name}/"
    snapshot = {}

    def download(path):
        if ubuntu:
            base = f"https://archive.ubuntu.com/ubuntu/pool"
            try:
                fetch(f"{base}/main/{prefix}/{name}/{path.name}", path)
            except subprocess.CalledProcessError:
                fetch(f"{base}/universe/{prefix}/{name}/{path.name}", path)
            return
        try:
            fetch(pool + path.name, path)
        except subprocess.CalledProcessError:
            if not snapshot:
                url = f"https://snapshot.debian.org/mr/package/{name}/{urllib.parse.quote(version, safe='')}/srcfiles?fileinfo=1"
                index = dest / "snapshot.json"
                fetch(url, index)
                for key, entries in json.loads(index.read_text())["fileinfo"].items():
                    for entry in entries:
                        snapshot[entry["name"]] = key
                index.unlink()
            key = snapshot[path.name]
            fetch("https://snapshot.debian.org/file/" + key, path)
            if digest(path, "sha1") != key:
                raise ValueError(path)

    if not dsc.exists():
        download(dsc)
    text = dsc.read_text()
    if f"\nVersion: {version}\n" not in text or f"\nSource: {name}\n" not in text:
        raise ValueError(dsc)
    files = re.findall(r"^ ([0-9a-f]{64}) +\d+ +(\S+)$", text, re.M)
    if not files:
        raise ValueError(dsc)
    for sha, file in files:
        if pathlib.Path(file).name != file:
            raise ValueError(file)
        path = dest / file
        if not path.exists() or digest(path, "sha256") != sha:
            download(path)
        if digest(path, "sha256") != sha:
            raise ValueError(path)


with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
    jobs = {pool.submit(collect, item): item for item in sorted(packages)}
    errors = 0
    for job in concurrent.futures.as_completed(jobs):
        if job.exception():
            errors += 1
            print(jobs[job], job.exception(), flush=True)
    print(f"{len(jobs)-errors}/{len(jobs)} {output.name} sources verified")
    sys.exit(bool(errors))
