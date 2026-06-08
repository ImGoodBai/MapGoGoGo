from __future__ import annotations

import os
import sqlite3
from pathlib import Path


ROOT_DIR = Path(__file__).resolve().parents[2]


def db_path() -> Path:
    configured = os.environ.get("MAPGAME_DB")
    if not configured:
        return ROOT_DIR / "data" / "mapgame.sqlite"
    path = Path(configured)
    return path if path.is_absolute() else ROOT_DIR / path


def connect() -> sqlite3.Connection:
    path = db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA busy_timeout = 5000")
    return conn


def init_db() -> None:
    with connect() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS participants (
              id TEXT PRIMARY KEY,
              nickname TEXT NOT NULL,
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS challenges (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL,
              description TEXT NOT NULL DEFAULT '',
              place_name TEXT NOT NULL,
              center_lat REAL NOT NULL,
              center_lng REAL NOT NULL,
              radius_m INTEGER NOT NULL,
              h3_resolution INTEGER NOT NULL,
              status TEXT NOT NULL DEFAULT 'active',
              starts_at TEXT NOT NULL,
              ends_at TEXT NOT NULL,
              created_by TEXT NOT NULL,
              created_at TEXT NOT NULL,
              FOREIGN KEY(created_by) REFERENCES participants(id)
            );

            CREATE TABLE IF NOT EXISTS challenge_cells (
              challenge_id TEXT NOT NULL,
              cell_id TEXT NOT NULL,
              lat REAL NOT NULL,
              lng REAL NOT NULL,
              PRIMARY KEY (challenge_id, cell_id),
              FOREIGN KEY(challenge_id) REFERENCES challenges(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_challenge_cells_challenge
              ON challenge_cells(challenge_id);

            CREATE TABLE IF NOT EXISTS user_challenge_sessions (
              id TEXT PRIMARY KEY,
              challenge_id TEXT NOT NULL,
              participant_id TEXT NOT NULL,
              started_at TEXT NOT NULL,
              ended_at TEXT,
              last_seen_at TEXT NOT NULL,
              FOREIGN KEY(challenge_id) REFERENCES challenges(id) ON DELETE CASCADE,
              FOREIGN KEY(participant_id) REFERENCES participants(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS user_unlocked_cells (
              challenge_id TEXT NOT NULL,
              participant_id TEXT NOT NULL,
              cell_id TEXT NOT NULL,
              source TEXT NOT NULL,
              accuracy_m REAL,
              speed_mps REAL,
              created_at TEXT NOT NULL,
              PRIMARY KEY (challenge_id, participant_id, cell_id),
              FOREIGN KEY(challenge_id, cell_id)
                REFERENCES challenge_cells(challenge_id, cell_id) ON DELETE CASCADE,
              FOREIGN KEY(participant_id) REFERENCES participants(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_unlocked_challenge
              ON user_unlocked_cells(challenge_id);
            CREATE INDEX IF NOT EXISTS idx_unlocked_participant
              ON user_unlocked_cells(challenge_id, participant_id);

            CREATE TABLE IF NOT EXISTS anti_cheat_events (
              id TEXT PRIMARY KEY,
              challenge_id TEXT NOT NULL,
              participant_id TEXT NOT NULL,
              reason TEXT NOT NULL,
              lat REAL,
              lng REAL,
              accuracy_m REAL,
              speed_mps REAL,
              created_at TEXT NOT NULL,
              FOREIGN KEY(challenge_id) REFERENCES challenges(id) ON DELETE CASCADE,
              FOREIGN KEY(participant_id) REFERENCES participants(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS challenge_progress_snapshots (
              id TEXT PRIMARY KEY,
              challenge_id TEXT NOT NULL,
              unlocked_cells INTEGER NOT NULL,
              participant_count INTEGER NOT NULL,
              created_at TEXT NOT NULL,
              FOREIGN KEY(challenge_id) REFERENCES challenges(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS admin_users (
              id TEXT PRIMARY KEY,
              username TEXT NOT NULL UNIQUE,
              password_hash TEXT NOT NULL,
              created_at TEXT NOT NULL
            );
            """
        )


def row_to_dict(row: sqlite3.Row | None) -> dict | None:
    if row is None:
        return None
    return {key: row[key] for key in row.keys()}
