// SQLite persistence (node:sqlite, zero dependencies).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function openDb(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'neural-core.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS events (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT UNIQUE NOT NULL,
      ts TEXT NOT NULL,
      source TEXT NOT NULL,
      target TEXT,
      type TEXT NOT NULL,
      status TEXT NOT NULL,
      duration_ms REAL,
      project_id TEXT,
      value REAL,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ev_ts ON events(ts);
    CREATE INDEX IF NOT EXISTS ev_source ON events(source, ts);
    CREATE INDEX IF NOT EXISTS ev_type ON events(type, ts);
    CREATE TABLE IF NOT EXISTS agents_state (
      id TEXT PRIMARY KEY,
      last_seen TEXT,
      state TEXT,
      json TEXT
    );
    CREATE TABLE IF NOT EXISTS commands (
      id TEXT PRIMARY KEY,
      ts TEXT NOT NULL,
      target TEXT NOT NULL,
      action TEXT NOT NULL,
      params TEXT,
      status TEXT NOT NULL,
      requires_approval INTEGER NOT NULL,
      reason TEXT,
      origin TEXT,
      updated TEXT
    );
    CREATE TABLE IF NOT EXISTS integrations (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      name TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      config TEXT NOT NULL,
      secrets TEXT,
      status TEXT NOT NULL,
      last_test TEXT,
      last_error TEXT,
      latency_ms REAL,
      retries INTEGER NOT NULL DEFAULT 0,
      next_retry TEXT,
      created TEXT NOT NULL
    );
  `);
  return db;
}
