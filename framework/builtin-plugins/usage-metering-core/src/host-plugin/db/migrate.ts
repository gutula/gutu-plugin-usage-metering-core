/** usage-metering-core schema — placeholder.
 *
 *  TODO: define CREATE TABLE statements for the plugin's resources.
 *  See gutu-plugin-entitlements-core/db/migrate.ts for the canonical
 *  pattern. Until that lands, the plugin is functional for the catalog
 *  gate (resources are declared on the manifest) but cannot persist
 *  records — POSTs will fail at insertRecord time. */

import { db } from "@gutu-host";

export function migrate(): void {
  // TODO: CREATE TABLE IF NOT EXISTS <table> ( … )
  void db;
}
