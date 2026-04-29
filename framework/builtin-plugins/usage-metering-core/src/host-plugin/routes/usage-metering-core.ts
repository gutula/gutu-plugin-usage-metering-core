/** usage-metering-core REST API. */
import { Hono, requireAuth, currentUser, getTenantContext } from "@gutu-host";
import {
  metersRegister, eventsRecord, quotasCheck, quotasReserve,
  quotasUpsert, snapshotGenerate,
} from "../actions";

export const usageMeteringCoreRoutes = new Hono();
usageMeteringCoreRoutes.use("*", requireAuth);

const tid = (): string => getTenantContext()?.tenantId ?? "default";
const err = (e: unknown) => ({
  status: /not found/i.test(String(e)) ? 404 : 400,
  body: { error: e instanceof Error ? e.message : String(e), code: "usage/error" },
});

usageMeteringCoreRoutes.post("/meters", async (c) => {
  try { return c.json(metersRegister({ tenantId: tid(), actor: currentUser(c).email, ...await c.req.json() }), 201); }
  catch (e) { const r = err(e); return c.json(r.body, r.status as 400 | 404); }
});
usageMeteringCoreRoutes.post("/events", async (c) => {
  try { return c.json(eventsRecord({ tenantId: tid(), actor: currentUser(c).email, ...await c.req.json() }), 201); }
  catch (e) { const r = err(e); return c.json(r.body, r.status as 400 | 404); }
});
usageMeteringCoreRoutes.post("/quotas", async (c) => {
  try { return c.json(quotasUpsert({ tenantId: tid(), actor: currentUser(c).email, ...await c.req.json() })); }
  catch (e) { const r = err(e); return c.json(r.body, r.status as 400 | 404); }
});
usageMeteringCoreRoutes.post("/quotas/check", async (c) => {
  try { return c.json(quotasCheck({ tenantId: tid(), ...await c.req.json() })); }
  catch (e) { const r = err(e); return c.json(r.body, r.status as 400 | 404); }
});
usageMeteringCoreRoutes.post("/quotas/reserve", async (c) => {
  try { return c.json(quotasReserve({ tenantId: tid(), actor: currentUser(c).email, ...await c.req.json() })); }
  catch (e) { const r = err(e); return c.json(r.body, r.status as 400 | 404); }
});
usageMeteringCoreRoutes.post("/snapshots", async (c) => {
  try { return c.json(snapshotGenerate({ tenantId: tid(), actor: currentUser(c).email, ...await c.req.json() }), 201); }
  catch (e) { const r = err(e); return c.json(r.body, r.status as 400 | 404); }
});
