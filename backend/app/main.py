from __future__ import annotations

import os
import uuid
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import Cookie, FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from dotenv import load_dotenv
from pydantic import BaseModel, Field

from .db import ROOT_DIR, connect, init_db, row_to_dict
from .geo import generate_circle_cells, latlng_to_cell, wgs84_to_gcj02


COOKIE_NAME = "mapgame_pid"
MAX_RADIUS_M = 2_000
MIN_RADIUS_M = 100
MAX_ACCURACY_M = 80
MAX_SPEED_MPS = 5.5

load_dotenv(ROOT_DIR / ".env")


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(title="MapGame 点亮挑战 API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:16]}"


def manual_unlock_enabled() -> bool:
    return os.environ.get("MAPGAME_ALLOW_MANUAL_UNLOCK") == "1"


class ParticipantUpdate(BaseModel):
    nickname: str = Field(default="", max_length=24)


class ChallengeCreate(BaseModel):
    name: str = Field(min_length=2, max_length=40)
    description: str = Field(default="", max_length=180)
    place_name: str = Field(min_length=1, max_length=80)
    center_lat: float
    center_lng: float
    radius_m: int = Field(default=500, ge=MIN_RADIUS_M, le=MAX_RADIUS_M)
    duration_hours: int = Field(default=72, ge=1, le=24 * 14)
    h3_resolution: int = Field(default=10, ge=8, le=11)


class PositionIn(BaseModel):
    lat: float
    lng: float
    accuracy_m: float | None = None
    speed_mps: float | None = None


class GeoConvertIn(BaseModel):
    lat: float
    lng: float


class UnlockIn(BaseModel):
    cell_ids: list[str] = Field(default_factory=list, max_length=50)
    source: str = Field(default="manual", max_length=24)
    accuracy_m: float | None = None
    speed_mps: float | None = None


class StatusIn(BaseModel):
    status: str = Field(pattern="^(active|paused|closed)$")


def default_nickname(participant_id: str) -> str:
    return f"探索者 {participant_id[-4:].upper()}"


def get_or_create_participant(
    response: Response,
    participant_id: Annotated[str | None, Cookie(alias=COOKIE_NAME)] = None,
) -> dict:
    current = now_iso()
    with connect() as conn:
        row = None
        if participant_id:
            row = conn.execute(
                "SELECT * FROM participants WHERE id = ?", (participant_id,)
            ).fetchone()
        if row is None:
            participant_id = new_id("p")
            nickname = default_nickname(participant_id)
            conn.execute(
                """
                INSERT INTO participants (id, nickname, created_at, updated_at)
                VALUES (?, ?, ?, ?)
                """,
                (participant_id, nickname, current, current),
            )
            row = conn.execute(
                "SELECT * FROM participants WHERE id = ?", (participant_id,)
            ).fetchone()
        conn.execute(
            "UPDATE participants SET updated_at = ? WHERE id = ?",
            (current, participant_id),
        )
        response.set_cookie(
            COOKIE_NAME,
            str(participant_id),
            max_age=60 * 60 * 24 * 365,
            httponly=False,
            samesite="lax",
        )
        return row_to_dict(row) or {}


def challenge_stats(conn, challenge_id: str) -> dict:
    total_cells = conn.execute(
        "SELECT COUNT(*) AS c FROM challenge_cells WHERE challenge_id = ?",
        (challenge_id,),
    ).fetchone()["c"]
    unlocked_cells = conn.execute(
        """
        SELECT COUNT(DISTINCT cell_id) AS c
        FROM user_unlocked_cells
        WHERE challenge_id = ?
        """,
        (challenge_id,),
    ).fetchone()["c"]
    participant_count = conn.execute(
        """
        SELECT COUNT(DISTINCT participant_id) AS c
        FROM user_unlocked_cells
        WHERE challenge_id = ?
        """,
        (challenge_id,),
    ).fetchone()["c"]
    return {
        "total_cells": total_cells,
        "unlocked_cells": unlocked_cells,
        "participant_count": participant_count,
        "progress": round(unlocked_cells / total_cells, 4) if total_cells else 0,
    }


def public_challenge(conn, row) -> dict:
    data = row_to_dict(row)
    if not data:
        raise HTTPException(status_code=404, detail="Challenge not found")
    data["stats"] = challenge_stats(conn, data["id"])
    return data


def record_event(
    conn,
    challenge_id: str,
    participant_id: str,
    reason: str,
    position: PositionIn,
) -> None:
    conn.execute(
        """
        INSERT INTO anti_cheat_events
          (id, challenge_id, participant_id, reason, lat, lng, accuracy_m, speed_mps, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            new_id("evt"),
            challenge_id,
            participant_id,
            reason,
            position.lat,
            position.lng,
            position.accuracy_m,
            position.speed_mps,
            now_iso(),
        ),
    )


@app.get("/api/health")
def health() -> dict:
    return {"ok": True, "time": now_iso()}


@app.get("/api/config")
def config() -> dict:
    amap_key = os.environ.get("AMAP_KEY") or os.environ.get("VITE_AMAP_KEY") or ""
    amap_security = (
        os.environ.get("AMAP_SECURITY_CODE")
        or os.environ.get("VITE_AMAP_SECURITY_CODE")
        or ""
    )
    return {
        "has_amap": bool(amap_key and amap_security),
        "amap_key": amap_key,
        "amap_security_code": amap_security,
        "max_accuracy_m": MAX_ACCURACY_M,
        "max_speed_mps": MAX_SPEED_MPS,
    }


@app.post("/api/geo/convert")
def convert_geo(payload: GeoConvertIn) -> dict:
    map_lat, map_lng = wgs84_to_gcj02(payload.lat, payload.lng)
    return {
        "lat": payload.lat,
        "lng": payload.lng,
        "map_lat": map_lat,
        "map_lng": map_lng,
    }


@app.get("/api/me")
def me(response: Response, participant=Cookie(default=None, alias=COOKIE_NAME)) -> dict:
    return {"participant": get_or_create_participant(response, participant)}


@app.post("/api/me")
def update_me(
    payload: ParticipantUpdate,
    response: Response,
    participant=Cookie(default=None, alias=COOKIE_NAME),
) -> dict:
    current = get_or_create_participant(response, participant)
    nickname = payload.nickname.strip() or default_nickname(current["id"])
    with connect() as conn:
        conn.execute(
            "UPDATE participants SET nickname = ?, updated_at = ? WHERE id = ?",
            (nickname, now_iso(), current["id"]),
        )
        row = conn.execute(
            "SELECT * FROM participants WHERE id = ?", (current["id"],)
        ).fetchone()
    return {"participant": row_to_dict(row)}


@app.get("/api/challenges")
def list_challenges() -> dict:
    with connect() as conn:
        rows = conn.execute(
            """
            SELECT * FROM challenges
            ORDER BY created_at DESC
            LIMIT 50
            """
        ).fetchall()
        return {"challenges": [public_challenge(conn, row) for row in rows]}


@app.post("/api/challenges")
def create_challenge(
    payload: ChallengeCreate,
    response: Response,
    participant=Cookie(default=None, alias=COOKIE_NAME),
) -> dict:
    creator = get_or_create_participant(response, participant)
    challenge_id = new_id("ch")
    current = now_iso()
    ends_at = (datetime.now(UTC) + timedelta(hours=payload.duration_hours)).isoformat(
        timespec="seconds"
    )
    cells = generate_circle_cells(
        payload.center_lat,
        payload.center_lng,
        payload.radius_m,
        payload.h3_resolution,
    )
    if not cells:
        raise HTTPException(status_code=400, detail="No cells generated")

    with connect() as conn:
        conn.execute(
            """
            INSERT INTO challenges
              (id, name, description, place_name, center_lat, center_lng, radius_m,
               h3_resolution, status, starts_at, ends_at, created_by, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)
            """,
            (
                challenge_id,
                payload.name.strip(),
                payload.description.strip(),
                payload.place_name.strip(),
                payload.center_lat,
                payload.center_lng,
                payload.radius_m,
                payload.h3_resolution,
                current,
                ends_at,
                creator["id"],
                current,
            ),
        )
        conn.executemany(
            """
            INSERT INTO challenge_cells (challenge_id, cell_id, lat, lng)
            VALUES (?, ?, ?, ?)
            """,
            [
                (challenge_id, cell["cell_id"], cell["lat"], cell["lng"])
                for cell in cells
            ],
        )
        row = conn.execute(
            "SELECT * FROM challenges WHERE id = ?", (challenge_id,)
        ).fetchone()
        return {"challenge": public_challenge(conn, row)}


@app.get("/api/challenges/{challenge_id}")
def get_challenge(
    challenge_id: str,
    response: Response,
    participant=Cookie(default=None, alias=COOKIE_NAME),
) -> dict:
    current = get_or_create_participant(response, participant)
    with connect() as conn:
        row = conn.execute(
            "SELECT * FROM challenges WHERE id = ?", (challenge_id,)
        ).fetchone()
        challenge = public_challenge(conn, row)
        cells = [
            row_to_dict(cell)
            for cell in conn.execute(
                """
                SELECT cell_id, lat, lng
                FROM challenge_cells
                WHERE challenge_id = ?
                ORDER BY cell_id
                """,
                (challenge_id,),
            ).fetchall()
        ]
        unlocked = [
            row_to_dict(cell)
            for cell in conn.execute(
                """
                SELECT DISTINCT cell_id
                FROM user_unlocked_cells
                WHERE challenge_id = ?
                """,
                (challenge_id,),
            ).fetchall()
        ]
        mine = [
            row_to_dict(cell)
            for cell in conn.execute(
                """
                SELECT cell_id
                FROM user_unlocked_cells
                WHERE challenge_id = ? AND participant_id = ?
                """,
                (challenge_id, current["id"]),
            ).fetchall()
        ]
        return {
            "challenge": challenge,
            "cells": cells,
            "unlocked": unlocked,
            "mine": mine,
            "participant": current,
        }


@app.get("/api/challenges/{challenge_id}/leaderboard")
def leaderboard(challenge_id: str) -> dict:
    with connect() as conn:
        rows = conn.execute(
            """
            SELECT p.id, p.nickname, COUNT(u.cell_id) AS unlocked_cells,
                   MAX(u.created_at) AS last_unlocked_at
            FROM user_unlocked_cells u
            JOIN participants p ON p.id = u.participant_id
            WHERE u.challenge_id = ?
            GROUP BY p.id, p.nickname
            ORDER BY unlocked_cells DESC, last_unlocked_at ASC
            LIMIT 100
            """,
            (challenge_id,),
        ).fetchall()
        return {"leaderboard": [row_to_dict(row) for row in rows]}


@app.post("/api/challenges/{challenge_id}/unlock")
def unlock_cells(
    challenge_id: str,
    payload: UnlockIn,
    response: Response,
    participant=Cookie(default=None, alias=COOKIE_NAME),
) -> dict:
    if not manual_unlock_enabled():
        raise HTTPException(status_code=403, detail="Manual unlock is disabled")
    current = get_or_create_participant(response, participant)
    current_time = now_iso()
    inserted = 0
    rejected: list[str] = []
    with connect() as conn:
        challenge = conn.execute(
            "SELECT * FROM challenges WHERE id = ? AND status = 'active'",
            (challenge_id,),
        ).fetchone()
        if not challenge:
            raise HTTPException(status_code=404, detail="Active challenge not found")
        for cell_id in payload.cell_ids:
            exists = conn.execute(
                """
                SELECT 1 FROM challenge_cells
                WHERE challenge_id = ? AND cell_id = ?
                """,
                (challenge_id, cell_id),
            ).fetchone()
            if not exists:
                rejected.append(cell_id)
                continue
            cur = conn.execute(
                """
                INSERT OR IGNORE INTO user_unlocked_cells
                  (challenge_id, participant_id, cell_id, source, accuracy_m, speed_mps, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    challenge_id,
                    current["id"],
                    cell_id,
                    payload.source,
                    payload.accuracy_m,
                    payload.speed_mps,
                    current_time,
                ),
            )
            inserted += cur.rowcount
        return {
            "inserted": inserted,
            "rejected": rejected,
            "stats": challenge_stats(conn, challenge_id),
        }


@app.post("/api/challenges/{challenge_id}/position")
def submit_position(
    challenge_id: str,
    payload: PositionIn,
    response: Response,
    participant=Cookie(default=None, alias=COOKIE_NAME),
) -> dict:
    current = get_or_create_participant(response, participant)
    with connect() as conn:
        challenge = conn.execute(
            "SELECT * FROM challenges WHERE id = ? AND status = 'active'",
            (challenge_id,),
        ).fetchone()
        if not challenge:
            raise HTTPException(status_code=404, detail="Active challenge not found")

        if payload.accuracy_m is not None and payload.accuracy_m > MAX_ACCURACY_M:
            record_event(conn, challenge_id, current["id"], "low_accuracy", payload)
            return {"accepted": False, "reason": "low_accuracy"}
        if payload.speed_mps is not None and payload.speed_mps > MAX_SPEED_MPS:
            record_event(conn, challenge_id, current["id"], "too_fast", payload)
            return {"accepted": False, "reason": "too_fast"}

        map_lat, map_lng = wgs84_to_gcj02(payload.lat, payload.lng)
        cell_id = latlng_to_cell(map_lat, map_lng, int(challenge["h3_resolution"]))
        exists = conn.execute(
            """
            SELECT 1 FROM challenge_cells
            WHERE challenge_id = ? AND cell_id = ?
            """,
            (challenge_id, cell_id),
        ).fetchone()
        if not exists:
            record_event(conn, challenge_id, current["id"], "outside_area", payload)
            return {
                "accepted": False,
                "reason": "outside_area",
                "cell_id": cell_id,
                "map_lat": map_lat,
                "map_lng": map_lng,
            }

        cur = conn.execute(
            """
            INSERT OR IGNORE INTO user_unlocked_cells
              (challenge_id, participant_id, cell_id, source, accuracy_m, speed_mps, created_at)
            VALUES (?, ?, ?, 'gps', ?, ?, ?)
            """,
            (
                challenge_id,
                current["id"],
                cell_id,
                payload.accuracy_m,
                payload.speed_mps,
                now_iso(),
            ),
        )
        return {
            "accepted": True,
            "inserted": cur.rowcount,
            "cell_id": cell_id,
            "map_lat": map_lat,
            "map_lng": map_lng,
            "stats": challenge_stats(conn, challenge_id),
        }


@app.get("/api/admin/summary")
def admin_summary() -> dict:
    with connect() as conn:
        challenge_count = conn.execute(
            "SELECT COUNT(*) AS c FROM challenges"
        ).fetchone()["c"]
        participant_count = conn.execute(
            "SELECT COUNT(*) AS c FROM participants"
        ).fetchone()["c"]
        unlocked_count = conn.execute(
            "SELECT COUNT(*) AS c FROM user_unlocked_cells"
        ).fetchone()["c"]
        event_count = conn.execute(
            "SELECT COUNT(*) AS c FROM anti_cheat_events"
        ).fetchone()["c"]
        challenges = [
            public_challenge(conn, row)
            for row in conn.execute(
                "SELECT * FROM challenges ORDER BY created_at DESC LIMIT 20"
            ).fetchall()
        ]
        events = [
            row_to_dict(row)
            for row in conn.execute(
                """
                SELECT reason, COUNT(*) AS count
                FROM anti_cheat_events
                GROUP BY reason
                ORDER BY count DESC
                """
            ).fetchall()
        ]
        unlock_sources = [
            row_to_dict(row)
            for row in conn.execute(
                """
                SELECT source, COUNT(*) AS count
                FROM user_unlocked_cells
                GROUP BY source
                ORDER BY count DESC
                """
            ).fetchall()
        ]
        recent_unlocks = [
            row_to_dict(row)
            for row in conn.execute(
                """
                SELECT u.challenge_id, c.name AS challenge_name, p.nickname, u.source,
                       u.accuracy_m, u.speed_mps, u.created_at
                FROM user_unlocked_cells u
                JOIN challenges c ON c.id = u.challenge_id
                JOIN participants p ON p.id = u.participant_id
                ORDER BY u.created_at DESC
                LIMIT 20
                """
            ).fetchall()
        ]
        return {
            "totals": {
                "challenges": challenge_count,
                "participants": participant_count,
                "unlocked_cells": unlocked_count,
                "anti_cheat_events": event_count,
            },
            "challenges": challenges,
            "event_breakdown": events,
            "unlock_source_breakdown": unlock_sources,
            "recent_unlocks": recent_unlocks,
        }


@app.post("/api/admin/challenges/{challenge_id}/status")
def update_status(challenge_id: str, payload: StatusIn) -> dict:
    with connect() as conn:
        cur = conn.execute(
            "UPDATE challenges SET status = ? WHERE id = ?",
            (payload.status, challenge_id),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Challenge not found")
        row = conn.execute(
            "SELECT * FROM challenges WHERE id = ?", (challenge_id,)
        ).fetchone()
        return {"challenge": public_challenge(conn, row)}


frontend_dist = ROOT_DIR / "frontend" / "dist"
if frontend_dist.exists():
    app.mount("/", StaticFiles(directory=frontend_dist, html=True), name="frontend")
