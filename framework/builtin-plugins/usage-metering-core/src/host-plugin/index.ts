/** Host-plugin contribution for usage-metering-core.
 *
 *  Quotas, usage events, aggregates, overage rules, billing snapshots for AI/SaaS/streaming.
 *
 *  STATUS: scaffold-only. Resources declared; actions/events/jobs/
 *  workflows TODO. Reference implementation lives in
 *  gutu-plugin-entitlements-core. */

import type { HostPlugin } from "@gutu-host/plugin-contract";
import { migrate } from "./db/migrate";
import { usageMeteringCoreRoutes } from "./routes/usage-metering-core";

export const hostPlugin: HostPlugin = {
  id: "usage-metering-core",
  version: "1.0.0",
  manifest: {
    label: "Usage Metering",
    description: "Quotas, usage events, aggregates, overage rules, billing snapshots for AI/SaaS/streaming.",
    icon: "Gauge",
    vendor: "gutu",
    permissions: ["db.read", "db.write", "audit.write"],
  },
  dependsOn: ["auth-core"],
  resources: [
      "usage.meters",
      "usage.events",
      "usage.aggregates",
      "usage.quotas",
      "usage.overage-rules",
      "usage.billing-snapshots"
  ],
  migrate,
  routes: [
    { mountPath: "/usage-metering", router: usageMeteringCoreRoutes },
  ],
  health: async () => ({ ok: true }),
};

export * from "./lib";
