import { pgTable, serial, integer, text, real, timestamp } from "drizzle-orm/pg-core";

export const measurementsTable = pgTable("measurements", {
  id: serial("id").primaryKey(),
  unitId: integer("unit_id").notNull(),
  type: text("type").notNull(),
  week: text("week").notNull(),
  value: real("value").notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Measurement = typeof measurementsTable.$inferSelect;
export type InsertMeasurement = typeof measurementsTable.$inferInsert;
