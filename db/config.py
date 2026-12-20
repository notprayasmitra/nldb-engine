"""Single source of truth for where the example SQLite database lives.

Vercel's deployment filesystem is read-only (only /tmp is writable), so on
Vercel the bundled db/example.db is copied to /tmp on first use and every
request in that instance works on the copy. Locally the file is used in place.

Note: /tmp is per-instance and ephemeral, so writes on Vercel are demo-only
and reset on cold starts. Use a hosted DB (Turso, Postgres, ...) for real data.
"""
import os
import shutil
from pathlib import Path

_BUNDLED_DB = Path(__file__).resolve().parent / "example.db"
_ON_VERCEL = bool(os.getenv("VERCEL"))


def get_db_path() -> str:
    override = os.getenv("DB_PATH")
    if override:
        return override
    if not _ON_VERCEL:
        return str(_BUNDLED_DB)

    runtime_copy = Path("/tmp/example.db")
    if not runtime_copy.exists():
        shutil.copyfile(_BUNDLED_DB, runtime_copy)
    return str(runtime_copy)
