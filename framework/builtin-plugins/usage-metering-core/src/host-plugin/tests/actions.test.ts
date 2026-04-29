import { describe, it, expect, beforeAll } from "bun:test";

let migrate: typeof import("../db/migrate").migrate;
let actions: typeof import("../actions");

beforeAll(async () => {
  process.env.DB_PATH ??= ":memory:";
  process.env.NODE_ENV = "test";
  await import("@gutu-host");
  const { migrate: hostMigrate } = await import("../../../../../../../../admin-panel/backend/src/migrations");
  hostMigrate();
  ({ migrate } = await import("../db/migrate"));
  actions = await import("../actions");
  migrate();
});

const tenant = (s: string) => `t-${s}-${Date.now()}`;

describe("usage-metering", () => {
  it("registers a meter and records an event", () => {
    const t = tenant("rec");
    actions.metersRegister({ tenantId: t, actor: "test", key: "ai.tokens", unit: "tokens", label: "AI tokens" });
    const r = actions.eventsRecord({ tenantId: t, actor: "test", meterKey: "ai.tokens", subjectId: "u1", quantity: 100 });
    expect(r.resource!.deduplicated).toBe(false);
  });

  it("idempotency key dedupes a re-submitted event", () => {
    const t = tenant("dup");
    const a = actions.eventsRecord({ tenantId: t, actor: "test", meterKey: "ai.tokens", subjectId: "u1", quantity: 50, idempotencyKey: "req-1" });
    const b = actions.eventsRecord({ tenantId: t, actor: "test", meterKey: "ai.tokens", subjectId: "u1", quantity: 50, idempotencyKey: "req-1" });
    expect(a.resource!.id).toBe(b.resource!.id);
    expect(b.resource!.deduplicated).toBe(true);
  });

  it("quota check allows when under cap, denies over-cap", () => {
    const t = tenant("quota");
    actions.quotasUpsert({ tenantId: t, actor: "test", subjectId: "u1", meterKey: "ai.tokens", windowKind: "month", hardCap: 1000 });
    const ok = actions.quotasCheck({ tenantId: t, subjectId: "u1", meterKey: "ai.tokens", windowKind: "month", request: 100 });
    expect(ok.resource!.allowed).toBe(true);
    actions.eventsRecord({ tenantId: t, actor: "test", meterKey: "ai.tokens", subjectId: "u1", quantity: 950 });
    const blocked = actions.quotasCheck({ tenantId: t, subjectId: "u1", meterKey: "ai.tokens", windowKind: "month", request: 100 });
    expect(blocked.resource!.allowed).toBe(false);
    expect(blocked.resource!.reason).toBe("over-cap");
  });

  it("quotas.reserve increments reserved and is honored by check", () => {
    const t = tenant("reserve");
    actions.quotasUpsert({ tenantId: t, actor: "test", subjectId: "u1", meterKey: "ai.tokens", windowKind: "month", hardCap: 100 });
    const res = actions.quotasReserve({ tenantId: t, actor: "test", subjectId: "u1", meterKey: "ai.tokens", windowKind: "month", request: 80 });
    expect(res.resource!.allowed).toBe(true);
    const second = actions.quotasReserve({ tenantId: t, actor: "test", subjectId: "u1", meterKey: "ai.tokens", windowKind: "month", request: 30 });
    expect(second.resource!.allowed).toBe(false);
  });

  it("snapshot.generate aggregates events in window", () => {
    const t = tenant("snap");
    actions.eventsRecord({ tenantId: t, actor: "test", meterKey: "ai.tokens", subjectId: "u1", quantity: 10 });
    actions.eventsRecord({ tenantId: t, actor: "test", meterKey: "ai.tokens", subjectId: "u1", quantity: 5 });
    const snap = actions.snapshotGenerate({
      tenantId: t, actor: "test", subjectId: "u1",
      periodStart: "2020-01-01T00:00:00.000Z",
      periodEnd: "2099-01-01T00:00:00.000Z",
    });
    expect(snap.resource!.meters["ai.tokens"]).toBe(15);
  });
});
