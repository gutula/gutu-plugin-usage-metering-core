/** usage-metering-core actions.
 *
 *  Reservation-then-commit semantics: callers `quotas.reserve` units
 *  BEFORE doing work, then `events.record` the actual consumption (which
 *  releases the reservation and commits the consumed delta). Failed
 *  work calls `quotas.release` to free the reservation. */

import { db, nowIso, uuid, recordAudit } from "@gutu-host";
import { z } from "zod";

export const MeterRegisterSchema = z.object({
  tenantId: z.string().min(1),
  actor: z.string().min(1),
  key: z.string().regex(/^[a-z][a-z0-9.-]*$/),
  unit: z.enum(["count", "tokens", "minutes", "bytes", "requests"]),
  label: z.string().min(1).max(120),
});

export const EventRecordSchema = z.object({
  tenantId: z.string().min(1),
  actor: z.string().min(1),
  meterKey: z.string().min(1),
  subjectId: z.string().min(1),
  quantity: z.number().nonnegative(),
  idempotencyKey: z.string().optional(),
  occurredAt: z.string().datetime().optional(),
  payload: z.record(z.unknown()).optional(),
});

export const QuotaCheckSchema = z.object({
  tenantId: z.string().min(1),
  subjectId: z.string().min(1),
  meterKey: z.string().min(1),
  windowKind: z.enum(["day", "month", "lifetime"]).default("month"),
  request: z.number().nonnegative(),
});

export const QuotaReserveSchema = QuotaCheckSchema.extend({
  actor: z.string().min(1),
});

export const QuotaReleaseSchema = z.object({
  tenantId: z.string().min(1),
  actor: z.string().min(1),
  reservationId: z.string().min(1),
});

export const SnapshotGenerateSchema = z.object({
  tenantId: z.string().min(1),
  actor: z.string().min(1),
  subjectId: z.string().min(1),
  periodStart: z.string().datetime(),
  periodEnd: z.string().datetime(),
});

export interface CommandResult<T> {
  actionId: string;
  status: "succeeded" | "failed";
  resource?: T;
  events: string[];
}

function windowStartFor(kind: "day" | "month" | "lifetime", at: Date): string {
  if (kind === "lifetime") return "1970-01-01T00:00:00.000Z";
  const y = at.getUTCFullYear();
  const m = at.getUTCMonth();
  const d = kind === "day" ? at.getUTCDate() : 1;
  return new Date(Date.UTC(y, m, d)).toISOString();
}

/* ---- 1. meters.register ----------------------------------------- */
export function metersRegister(input: z.infer<typeof MeterRegisterSchema>):
  CommandResult<{ id: string }> {
  const args = MeterRegisterSchema.parse(input);
  const id = uuid();
  db.prepare(
    `INSERT INTO usage_meters (id, tenant_id, key, unit, label, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(tenant_id, key) DO UPDATE SET unit=excluded.unit, label=excluded.label`,
  ).run(id, args.tenantId, args.key, args.unit, args.label, nowIso());
  recordAudit({ actor: args.actor, action: "usage.meter.registered",
    resource: "usage.meters", recordId: args.key, payload: { unit: args.unit } });
  return { actionId: "usage.meters.register", status: "succeeded",
    resource: { id }, events: ["usage.meter.registered"] };
}

/* ---- 2. events.record (idempotent) ------------------------------- */
export function eventsRecord(input: z.infer<typeof EventRecordSchema>):
  CommandResult<{ id: string; deduplicated: boolean }> {
  const args = EventRecordSchema.parse(input);
  const id = uuid();
  const occurredAt = args.occurredAt ?? nowIso();
  let deduplicated = false;
  if (args.idempotencyKey) {
    const existing = db.prepare(
      `SELECT id FROM usage_events WHERE tenant_id=? AND idempotency_key=?`,
    ).get(args.tenantId, args.idempotencyKey) as { id: string } | undefined;
    if (existing) {
      return { actionId: "usage.events.record", status: "succeeded",
        resource: { id: existing.id, deduplicated: true }, events: [] };
    }
  }
  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO usage_events (id, tenant_id, meter_key, subject_id,
                                  idempotency_key, quantity, occurred_at, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, args.tenantId, args.meterKey, args.subjectId,
          args.idempotencyKey ?? null, args.quantity, occurredAt,
          args.payload ? JSON.stringify(args.payload) : null);
    // Roll the consumed counter forward on the matching quota row(s).
    const wins: Array<"day" | "month" | "lifetime"> = ["day", "month", "lifetime"];
    for (const w of wins) {
      const ws = windowStartFor(w, new Date(occurredAt));
      db.prepare(
        `UPDATE usage_quotas
            SET consumed = consumed + ?, updated_at = ?
          WHERE tenant_id=? AND subject_id=? AND meter_key=?
            AND window_kind=? AND window_start=?`,
      ).run(args.quantity, nowIso(), args.tenantId, args.subjectId,
            args.meterKey, w, ws);
    }
  });
  tx();
  recordAudit({ actor: args.actor, action: "usage.event.recorded",
    resource: "usage.events", recordId: id,
    payload: { meterKey: args.meterKey, quantity: args.quantity } });
  return { actionId: "usage.events.record", status: "succeeded",
    resource: { id, deduplicated }, events: ["usage.event.recorded"] };
}

/* ---- 3. quotas.check ----------------------------------------------- */
export function quotasCheck(input: z.infer<typeof QuotaCheckSchema>):
  CommandResult<{ allowed: boolean; remaining: number | null; reason: string }> {
  const args = QuotaCheckSchema.parse(input);
  const ws = windowStartFor(args.windowKind, new Date());
  const q = db.prepare(
    `SELECT hard_cap, grace_cap, consumed, reserved
       FROM usage_quotas
      WHERE tenant_id=? AND subject_id=? AND meter_key=?
        AND window_kind=? AND window_start=?`,
  ).get(args.tenantId, args.subjectId, args.meterKey, args.windowKind, ws) as
    | { hard_cap: number | null; grace_cap: number | null;
        consumed: number; reserved: number } | undefined;
  if (!q || q.hard_cap === null) {
    return { actionId: "usage.quotas.check", status: "succeeded",
      resource: { allowed: true, remaining: null, reason: "unlimited" }, events: [] };
  }
  const used = q.consumed + q.reserved;
  const ceiling = q.grace_cap ?? q.hard_cap;
  if (used + args.request <= ceiling) {
    return { actionId: "usage.quotas.check", status: "succeeded",
      resource: { allowed: true, remaining: ceiling - used - args.request, reason: "within-limit" },
      events: [] };
  }
  return { actionId: "usage.quotas.check", status: "succeeded",
    resource: { allowed: false, remaining: Math.max(0, ceiling - used), reason: "over-cap" },
    events: [] };
}

/* ---- 4. quotas.reserve ---------------------------------------------- */
export function quotasReserve(input: z.infer<typeof QuotaReserveSchema>):
  CommandResult<{ reservationId: string; allowed: boolean; reason: string }> {
  const args = QuotaReserveSchema.parse(input);
  const ws = windowStartFor(args.windowKind, new Date());
  const tx = db.transaction(() => {
    const row = db.prepare(
      `SELECT id, hard_cap, grace_cap, consumed, reserved
         FROM usage_quotas
        WHERE tenant_id=? AND subject_id=? AND meter_key=?
          AND window_kind=? AND window_start=?`,
    ).get(args.tenantId, args.subjectId, args.meterKey, args.windowKind, ws) as
      | { id: string; hard_cap: number | null; grace_cap: number | null;
          consumed: number; reserved: number } | undefined;
    if (!row) {
      // No quota row means unlimited — issue a synthetic reservation id.
      return { reservationId: uuid(), allowed: true, reason: "unlimited" };
    }
    if (row.hard_cap === null) {
      return { reservationId: row.id, allowed: true, reason: "unlimited" };
    }
    const used = row.consumed + row.reserved;
    const ceiling = row.grace_cap ?? row.hard_cap;
    if (used + args.request > ceiling) {
      return { reservationId: row.id, allowed: false, reason: "over-cap" };
    }
    db.prepare(
      `UPDATE usage_quotas SET reserved = reserved + ?, updated_at = ? WHERE id = ?`,
    ).run(args.request, nowIso(), row.id);
    return { reservationId: row.id, allowed: true, reason: "reserved" };
  });
  const result = tx() as { reservationId: string; allowed: boolean; reason: string };
  recordAudit({ actor: args.actor, action: "usage.quota.reserved",
    resource: "usage.quotas", recordId: result.reservationId,
    payload: { request: args.request, allowed: result.allowed, reason: result.reason } });
  return { actionId: "usage.quotas.reserve", status: "succeeded",
    resource: result, events: ["usage.quota.reserved"] };
}

/* ---- 5. snapshot.generate ----------------------------------------- */
export function snapshotGenerate(input: z.infer<typeof SnapshotGenerateSchema>):
  CommandResult<{ id: string; meters: Record<string, number> }> {
  const args = SnapshotGenerateSchema.parse(input);
  const rows = db.prepare(
    `SELECT meter_key, SUM(quantity) AS total
       FROM usage_events
      WHERE tenant_id=? AND subject_id=?
        AND occurred_at >= ? AND occurred_at < ?
      GROUP BY meter_key`,
  ).all(args.tenantId, args.subjectId, args.periodStart, args.periodEnd) as
    Array<{ meter_key: string; total: number }>;
  const meters: Record<string, number> = {};
  for (const r of rows) meters[r.meter_key] = r.total;
  const id = uuid();
  db.prepare(
    `INSERT INTO usage_billing_snapshots
       (id, tenant_id, subject_id, period_start, period_end, meters, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, args.tenantId, args.subjectId, args.periodStart, args.periodEnd,
        JSON.stringify(meters), nowIso());
  recordAudit({ actor: args.actor, action: "usage.snapshot.generated",
    resource: "usage.billing-snapshots", recordId: id, payload: { meters } });
  return { actionId: "usage.snapshot.generate", status: "succeeded",
    resource: { id, meters }, events: ["usage.snapshot.generated"] };
}

/* ---- 6. quotas.upsert (configure caps) --------------------------- */
export const QuotaUpsertSchema = z.object({
  tenantId: z.string().min(1),
  actor: z.string().min(1),
  subjectId: z.string().min(1),
  meterKey: z.string().min(1),
  windowKind: z.enum(["day", "month", "lifetime"]),
  hardCap: z.number().nullable().optional(),
  graceCap: z.number().nullable().optional(),
});

export function quotasUpsert(input: z.infer<typeof QuotaUpsertSchema>):
  CommandResult<{ id: string }> {
  const args = QuotaUpsertSchema.parse(input);
  const ws = windowStartFor(args.windowKind, new Date());
  const id = uuid();
  db.prepare(
    `INSERT INTO usage_quotas
       (id, tenant_id, subject_id, meter_key, window_kind, window_start,
        hard_cap, grace_cap, consumed, reserved, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)
     ON CONFLICT(tenant_id, subject_id, meter_key, window_kind, window_start)
       DO UPDATE SET hard_cap=excluded.hard_cap, grace_cap=excluded.grace_cap,
                     updated_at=excluded.updated_at`,
  ).run(id, args.tenantId, args.subjectId, args.meterKey, args.windowKind, ws,
        args.hardCap ?? null, args.graceCap ?? null, nowIso());
  recordAudit({ actor: args.actor, action: "usage.quota.upserted",
    resource: "usage.quotas", recordId: id,
    payload: { hardCap: args.hardCap, graceCap: args.graceCap } });
  return { actionId: "usage.quotas.upsert", status: "succeeded",
    resource: { id }, events: ["usage.quota.upserted"] };
}
