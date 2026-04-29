/** usage-metering-core REST API — placeholder.
 *
 *  TODO: implement routes for the actions listed in
 *  docs/internet-products/01-todo.md §1.x for this plugin. */

import { Hono, requireAuth } from "@gutu-host";

export const usageMeteringCoreRoutes = new Hono();
usageMeteringCoreRoutes.use("*", requireAuth);

usageMeteringCoreRoutes.get("/", (c) => c.json({
  plugin: "usage-metering-core",
  status: "scaffold",
  resources: ["usage.meters","usage.events","usage.aggregates","usage.quotas","usage.overage-rules","usage.billing-snapshots"],
}));
