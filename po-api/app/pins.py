"""Map pins shared by everyone using the same Pipeline Overwatch instance."""

import sqlite3
from contextlib import closing
from typing import Annotated

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field, StringConstraints

from app.db import DATABASE_PATH


router = APIRouter(prefix="/pins", tags=["pins"])
PinId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$")]
Latitude = Annotated[float, Field(strict=True, ge=-90, le=90)]
Longitude = Annotated[float, Field(strict=True, ge=-180, le=180)]


class PinName(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80, pattern=r"^[^\x00]+$")]


class PinLocation(PinName):
    coordinates: tuple[Latitude, Longitude]


class Pin(PinLocation):
    id: PinId


def from_row(row: tuple[str, str, float, float]) -> Pin:
    pin_id, name, latitude, longitude = row
    return Pin(id=pin_id, name=name, coordinates=(latitude, longitude))


@router.get("")
def list_pins() -> list[Pin]:
    with closing(sqlite3.connect(DATABASE_PATH)) as conn:
        rows = conn.execute("SELECT id, name, latitude, longitude FROM pins ORDER BY id").fetchall()
    return [from_row(row) for row in rows]


@router.put("/{pin_id}")
def create_pin(pin_id: PinId, pin: PinLocation) -> Pin:
    # Retries and legacy imports are idempotent. An existing team edit wins.
    with closing(sqlite3.connect(DATABASE_PATH)) as conn, conn:
        conn.execute(
            "INSERT INTO pins (id, name, latitude, longitude) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO NOTHING",
            (pin_id, pin.name, *pin.coordinates),
        )
        row = conn.execute("SELECT id, name, latitude, longitude FROM pins WHERE id = ?", (pin_id,)).fetchone()
    return from_row(row)


@router.patch("/{pin_id}")
def rename_pin(pin_id: PinId, change: PinName) -> Pin:
    with closing(sqlite3.connect(DATABASE_PATH)) as conn, conn:
        row = conn.execute(
            "UPDATE pins SET name = ? WHERE id = ? RETURNING id, name, latitude, longitude",
            (change.name, pin_id),
        ).fetchone()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Pin not found")
    return from_row(row)


@router.delete("/{pin_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_pin(pin_id: PinId) -> None:
    with closing(sqlite3.connect(DATABASE_PATH)) as conn, conn:
        conn.execute("DELETE FROM pins WHERE id = ?", (pin_id,))
