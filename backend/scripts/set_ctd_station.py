"""Tag the ZENTRA CTD station so it cannot be confused with Sto Niño AWS.

Idempotent: run it as many times as needed. It finds the single station whose
code starts with ``z6-`` and sets its name and type to the CTD identity.

Usage:
    python scripts/set_ctd_station.py
"""

import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BASE_DIR))

from app import models  # noqa: E402,F401
from app.config import get_settings  # noqa: E402
from app.extensions import db  # noqa: E402
from app.models import Station  # noqa: E402

db.init(get_settings())

stations = [
    station for station in Station.query.all()
    if (station.station_code or "").lower().startswith("z6-")
]

if not stations:
    raise SystemExit("No station with a code starting 'z6-' was found. Nothing to do.")

for station in stations:
    changes = []
    if station.name != "Sto Niño (CTD)":
        changes.append(f"name {station.name!r} -> 'Sto Niño (CTD)'")
        station.name = "Sto Niño (CTD)"
    if station.station_type != "CTD":
        changes.append(f"type {station.station_type!r} -> 'CTD'")
        station.station_type = "CTD"
    print(
        f"{station.station_code}: "
        + (", ".join(changes) if changes else "already correct")
    )

db.session.commit()
