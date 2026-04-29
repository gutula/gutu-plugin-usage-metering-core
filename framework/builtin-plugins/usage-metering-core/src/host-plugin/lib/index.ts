/** Cross-plugin API surface for usage-metering-core. */
export {
  metersRegister, eventsRecord, quotasCheck, quotasReserve,
  quotasUpsert, snapshotGenerate,
  MeterRegisterSchema, EventRecordSchema, QuotaCheckSchema,
  QuotaReserveSchema, QuotaUpsertSchema, SnapshotGenerateSchema,
  type CommandResult,
} from "../actions";
