from __future__ import annotations

import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.app.geo import wgs84_to_gcj02


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("MAPGAME_DB", str(tmp_path / "test.sqlite"))
    monkeypatch.setenv("MAPGAME_ALLOW_MANUAL_UNLOCK", "1")
    from backend.app.db import init_db
    from backend.app.main import app

    init_db()
    with TestClient(app) as test_client:
        yield test_client


def test_challenge_lifecycle(client: TestClient) -> None:
    me = client.get("/api/me").json()["participant"]
    assert me["id"].startswith("p_")

    created = client.post(
        "/api/challenges",
        json={
            "name": "点亮测试公园",
            "place_name": "测试公园",
            "center_lat": 39.9042,
            "center_lng": 116.4074,
            "radius_m": 300,
            "duration_hours": 24,
            "h3_resolution": 10,
        },
    ).json()["challenge"]
    assert created["stats"]["total_cells"] > 0

    detail = client.get(f"/api/challenges/{created['id']}").json()
    first_cell = detail["cells"][0]
    unlock = client.post(
        f"/api/challenges/{created['id']}/unlock",
        json={"cell_ids": [first_cell["cell_id"]], "source": "test"},
    ).json()
    assert unlock["inserted"] == 1
    assert unlock["stats"]["unlocked_cells"] == 1

    duplicate = client.post(
        f"/api/challenges/{created['id']}/unlock",
        json={"cell_ids": [first_cell["cell_id"]], "source": "test"},
    ).json()
    assert duplicate["inserted"] == 0

    leaderboard = client.get(f"/api/challenges/{created['id']}/leaderboard").json()
    assert leaderboard["leaderboard"][0]["unlocked_cells"] == 1


def test_position_filters(client: TestClient) -> None:
    gps_lat, gps_lng = 39.9042, 116.4074
    map_lat, map_lng = wgs84_to_gcj02(gps_lat, gps_lng)
    challenge = client.post(
        "/api/challenges",
        json={
            "name": "速度测试",
            "place_name": "测试点",
            "center_lat": map_lat,
            "center_lng": map_lng,
            "radius_m": 300,
            "h3_resolution": 10,
        },
    ).json()["challenge"]

    low_accuracy = client.post(
        f"/api/challenges/{challenge['id']}/position",
        json={"lat": gps_lat, "lng": gps_lng, "accuracy_m": 200, "speed_mps": 1},
    ).json()
    assert low_accuracy["accepted"] is False
    assert low_accuracy["reason"] == "low_accuracy"

    too_fast = client.post(
        f"/api/challenges/{challenge['id']}/position",
        json={"lat": gps_lat, "lng": gps_lng, "accuracy_m": 20, "speed_mps": 12},
    ).json()
    assert too_fast["accepted"] is False
    assert too_fast["reason"] == "too_fast"

    accepted = client.post(
        f"/api/challenges/{challenge['id']}/position",
        json={"lat": gps_lat, "lng": gps_lng, "accuracy_m": 20, "speed_mps": 1},
    ).json()
    assert accepted["accepted"] is True
    assert accepted["map_lat"] == pytest.approx(map_lat)
    assert accepted["map_lng"] == pytest.approx(map_lng)

    refreshed = client.get(f"/api/challenges/{challenge['id']}").json()
    assert accepted["cell_id"] in {cell["cell_id"] for cell in refreshed["unlocked"]}
    assert accepted["cell_id"] in {cell["cell_id"] for cell in refreshed["mine"]}
    assert refreshed["challenge"]["stats"]["unlocked_cells"] == 1

    summary = client.get("/api/admin/summary").json()
    assert summary["totals"]["anti_cheat_events"] == 2
