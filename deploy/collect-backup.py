"""Receive and verify encrypted household backups. No integration is started."""
from __future__ import annotations

import argparse
import datetime as dt
import io
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import tarfile
import tempfile

os.umask(0o077)
root = Path(__file__).resolve().parent
archive = root / "Backups"
pattern = re.compile(r"[0-9]{8}T[0-9]{6}Z\.cms")
# launchd may expose only the macOS LibreSSL build, which cannot open these
# authenticated CMS envelopes. Select a compatible binary explicitly.
def openssl_path():
    for path in ("/opt/homebrew/bin/openssl", "/usr/local/bin/openssl", shutil.which("openssl")):
        if path and os.access(path, os.X_OK):
            version = subprocess.check_output([path, "version"], text=True, timeout=5)
            if re.match(r"OpenSSL (?:[3-9]|[1-9]\d+)\.", version):
                return path
    raise RuntimeError("Backup verification needs OpenSSL 3 or later")


openssl = openssl_path()


def verify(bundle: Path, restore: Path | None = None):
    decrypted = subprocess.run(
        [openssl, "cms", "-decrypt", "-binary", "-inform", "DER", "-inkey",
         root / "restore.key", "-recip", root / "backup.crt", "-in", bundle],
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
    )
    if decrypted.returncode:
        raise ValueError(f"Could not authenticate or decrypt {bundle.name}. Check the archive and restore key.")
    with tempfile.TemporaryDirectory(dir=root) as work:
        fields = {"home.sqlite", "household.json", "openai.env"}
        with tarfile.open(fileobj=io.BytesIO(decrypted.stdout), mode="r:") as tar:
            for entry in tar:
                if entry.name not in fields or not entry.isfile():
                    raise ValueError("Unexpected archive entry")
                fields.remove(entry.name)
                with (Path(work) / entry.name).open("xb") as dest:
                    shutil.copyfileobj(tar.extractfile(entry), dest)
        if fields - {"openai.env"}:
            raise ValueError("Incomplete backup")
        cfg = json.loads((Path(work) / "household.json").read_text())
        if len(cfg.get("people", [])) != 2 or not cfg.get("host"):
            raise ValueError("Invalid configuration")
        con = sqlite3.connect((Path(work) / "home.sqlite").as_uri() + "?immutable=1", uri=True)
        try:
            con.execute("PRAGMA trusted_schema=OFF")
            con.execute("PRAGMA query_only=ON")
            if con.execute("PRAGMA integrity_check").fetchall() != [("ok",)] or con.execute("PRAGMA foreign_key_check").fetchone():
                raise ValueError("Inconsistent database")
            state = json.loads(con.execute("SELECT data FROM household WHERE id=1").fetchone()[0])
            if not {"meals", "tasks", "stock", "extras"} <= state.keys():
                raise ValueError("Missing household data")
            if con.execute("SELECT count(*) FROM members WHERE actor IN (0,1)").fetchone()[0] != 2:
                raise ValueError("Missing household profiles")
        finally:
            con.close()
        if restore:
            shutil.copytree(work, restore)


def collect(host: str):
    ssh = ["ssh", "-oBatchMode=yes", "-oConnectTimeout=15", "-oStrictHostKeyChecking=yes", host]
    directory = "services/pe-masa/backups/daily"
    names = subprocess.check_output(ssh + ["ls -1 " + directory], text=True, timeout=30)
    names = sorted(n for n in names.splitlines() if pattern.fullmatch(n))
    if not names:
        raise ValueError("No backup available")
    archive.mkdir(exist_ok=True, mode=0o700)
    damaged = []
    for name in names:
        target = archive / name
        if target.exists():
            continue
        with tempfile.TemporaryDirectory(dir=root) as work:
            part = Path(work) / name
            with part.open("xb") as file:
                subprocess.run(ssh + ["cat " + directory + "/" + name], stdout=file, check=True, timeout=300)
            try:
                verify(part)
            except (ValueError, KeyError, TypeError, tarfile.TarError, sqlite3.Error):
                damaged.append(name)
                continue
            part.rename(target)
    if damaged:
        raise ValueError("Snapshots failed verification: " + ", ".join(damaged))
    verify(archive / names[-1])
    now = dt.datetime.now(dt.timezone.utc)
    latest = dt.datetime.strptime(names[-1], "%Y%m%dT%H%M%SZ.cms").replace(tzinfo=dt.timezone.utc)
    if now - latest > dt.timedelta(hours=36):
        raise ValueError("Last snapshot is over 36 hours old")
    # Keep one month of local copies and at least two verified snapshots.
    saved = sorted(p for p in archive.iterdir() if pattern.fullmatch(p.name))
    for old in saved[:-2]:
        if (now.timestamp() - old.stat().st_mtime) > 31 * 86400:
            old.unlink()
    print("Verified", names[-1], "on", now.isoformat())


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    source = cli.add_mutually_exclusive_group(required=True)
    source.add_argument("--collect", metavar="SSH_HOST")
    source.add_argument("--verify", type=Path)
    cli.add_argument("--restore", type=Path, help="copy into a new private directory")
    args = cli.parse_args()
    if args.collect and not args.restore:
        collect(args.collect)
    elif args.verify:
        verify(args.verify, args.restore)
        print("Verified database, both profiles, configuration and household fields")
    else:
        cli.error("--restore requires --verify")
