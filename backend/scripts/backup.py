"""Back up EMIS data: PostgreSQL database + uploaded files + generated reports.

Run on the server (where DATABASE_URL points to PostgreSQL):
    python scripts/backup.py

Produces one timestamped folder under BACKUP_DIR (default ./backups):
    emis_backup_YYYYmmdd_HHMMSS/
        database.sql       pg_dump (PostgreSQL) or sqlite .db (SQLite)
        uploads/           original Excel/CSV files
        reports/           generated PDF/Word/Excel + branch PDFs
        manifest.txt       what was included and when

For a scheduled backup, add a cron entry, e.g. daily at 2am:
    0 2 * * * cd /path/to/emis/backend && ./venv/bin/python scripts/backup.py
"""

import os
import shutil
import sqlite3
import subprocess
import sys
from datetime import datetime
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BASE_DIR))

from app.config import get_settings  # noqa: E402


def _pg_dump(target: Path, url: str):
    """Dump a PostgreSQL database using pg_dump from PATH."""
    with open(target, "wb") as handle:
        result = subprocess.run(
            ["pg_dump", "--no-owner", "--no-privileges", url],
            stdout=handle,
            stderr=subprocess.PIPE,
        )
    if result.returncode != 0:
        raise RuntimeError(f"pg_dump failed: {result.stderr.decode(errors='replace')[:300]}")


def _sqlite_backup(target: Path, url: str):
    path = url.split(":///", 1)[-1]
    if not Path(path).exists():
        raise RuntimeError(f"SQLite database not found: {path}")
    source = sqlite3.connect(path)
    destination = sqlite3.connect(target)
    source.backup(destination)
    destination.close()
    source.close()


def _copy_tree(src: str, dst: Path):
    if os.path.isdir(src):
        shutil.copytree(src, dst, dirs_exist_ok=True)
        return sum(1 for _ in Path(dst).rglob("*") if _.is_file())
    return 0


def main():
    settings = get_settings()
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    root = Path(os.getenv("BACKUP_DIR", "./backups")) / f"emis_backup_{stamp}"
    root.mkdir(parents=True, exist_ok=True)

    url = settings.DATABASE_URL
    if url.startswith("postgres"):
        db_file = root / "database.sql"
        _pg_dump(db_file, url)
        db_label = f"PostgreSQL pg_dump -> {db_file.name}"
    else:
        db_file = root / "emis_dev.db"
        _sqlite_backup(db_file, url)
        db_label = f"SQLite backup -> {db_file.name}"

    uploads = _copy_tree(settings.UPLOAD_FOLDER, root / "uploads")
    reports = _copy_tree(settings.REPORT_FOLDER, root / "reports")

    manifest = root / "manifest.txt"
    manifest.write_text(
        "\n".join([
            f"EMIS backup created {datetime.now().isoformat()}",
            f"Database: {db_label}",
            f"Uploaded files: {uploads}",
            f"Report files: {reports}",
        ]),
        encoding="utf-8",
    )
    print(f"Backup complete: {root.resolve()}")
    print(f"  {db_label}")
    print(f"  {uploads} uploaded files, {reports} report files")


if __name__ == "__main__":
    main()
