"""Publish only the verified x64 AppImage, excluding the co-built Debian package."""
import base64
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys

import yaml


def digest(path, algorithm):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, algorithm)


def package(version):
    release = Path("release")
    image, = release.glob("*.AppImage")
    manifest = yaml.safe_load((release / "latest-linux.yml").read_text())
    entry, = [f for f in manifest["files"] if f["url"] == image.name]
    checksum = base64.b64encode(digest(image, "sha512").digest()).decode()
    if (manifest["version"] != version or entry["sha512"] != checksum
            or entry["size"] != image.stat().st_size):
        raise ValueError("AppImage differs from electron-builder metadata")
    offset = subprocess.check_output([str(image), "--appimage-offset"], text=True).strip()
    config = yaml.safe_load(subprocess.check_output([
        "unsquashfs", "-cat", "-o", offset, str(image), "resources/app-update.yml"
    ]))
    if (config["provider"] != "github" or config.get("channel", "latest") != "latest"
            or f'{config["owner"]}/{config["repo"]}' != os.environ["GITHUB_REPOSITORY"]):
        raise ValueError("Unexpected update feed")
    out = Path("simple-mods-dist")
    out.mkdir()
    target = out / "T3-simple-mods-x64.AppImage"
    image.rename(target)
    entry["url"] = target.name
    manifest.update(files=[entry], path=target.name, sha512=checksum)
    feed = out / "latest-linux.yml"
    feed.write_text(yaml.safe_dump(manifest, sort_keys=False))
    icon = out / "icon.png"
    shutil.copyfile("assets/prod/black-universal-1024.png", icon)
    shutil.copyfile("simple-mods/RELEASE.md", out / "notes.md")
    (out / "SHA256SUMS").write_text("".join(
        f'{digest(p, "sha256").hexdigest()}  {p.name}\n' for p in (target, icon, feed)
    ))


if __name__ == "__main__":
    package(sys.argv[1])
