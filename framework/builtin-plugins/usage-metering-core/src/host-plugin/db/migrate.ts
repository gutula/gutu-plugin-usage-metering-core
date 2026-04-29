/** usage-metering-core schema. Idempotent. */
import { db } from "@gutu-host";

export function migrate(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS usage_meters (
      id          TEXT PRIMARY KEY,
      tenant_id   TEXT NOT NULL,
      key         TEXT NOT NULL,
      unit        TEXT NOT NULL,
      label       TEXT NOT NULL,
      created_at  TEXT NOT NULL,
      UNIQUE (tenant_id, key)
    );

    CREATE TABLE IF NOT EXISTS usage_events (
      id          TEXT PRIMARY KEY,
      tenant_id   TEXT NOT NULL,
      meter_key   TEXT NOT NULL,
      subject_id  TEXT NOT NULL,
      idempotency_key TEXT,
      quantity    REAL NOT NULL,
      occurred_at TEXT NOT NULL,
      payload     TEXT,
      UNIQUE (tenant_id, idempotency_key)
    );
    CREATE INDEX IF NOT EXISTS usage_events_subj_idx
      ON usage_events(tenant_id, subject_id, meter_key, occurred_at);

    CREATE TABLE IF NOT EXISTS usage_quotas (
      id          TEXT PRIMARY KEY,
      tenant_id   TEXT NOT NULL,
      subject_id  TEXT NOT NULL,
      meter_key   TEXT NOT NULL,
      window_kind TEXT NOT NULL,
      window_start TEXT NOT NULL,
      hard_cap    REAL,
      grace_cap   REAL,
      consumed    REAL NOT NULL DEFAULT 0,
      reserved    REAL NOT NULL DEFAULT 0,
      updated_at  TEXT NOT NULL,
      UNIQUE (tenant_id, subject_id, meter_key, window_kind, window_start)
    );

    CREATE TABLE IF NOT EXISTS usage_billing_snapshots (
      id            TEXT PRIMARY KEY,
      tenant_id     TEXT NOT NULL,
      subject_id    TEXT NOT NULL,
      period_start  TEXT NOT NULL,
      period_end    TEXT NOT NULL,
      meters        TEXT NOT NULL,
      created_at    TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS usage_billing_subj_idx
      ON usage_billing_snapshots(tenant_id, subject_id, period_end);
  `);
}
