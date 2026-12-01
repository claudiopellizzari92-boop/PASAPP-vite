import { pgTable, text, serial, integer, json } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export type HistoryEntry = {
  date: string;
  action: string;
  user: string;
};

export const tasksTable = pgTable("tasks", {
  id: serial("id").primaryKey(),
  unitId: integer("unit_id").notNull(),
  level: text("level").notNull(),
  category: text("category").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  priority: text("priority").notNull().default("normal"),
  type: text("type").notNull().default("reparacion"),
  status: text("status").notNull().default("pendiente"),
  assignee: text("assignee").notNull().default(""),
  createdAt: text("created_at").notNull(),
  dueDate: text("due_date").notNull().default(""),
  history: json("history").$type<HistoryEntry[]>().notNull().default([]),
  photoStart: text("photo_start"),
  photoComplete: text("photo_complete"),
  photosStart: json("photos_start").$type<string[]>().default([]),
  photosComplete: json("photos_complete").$type<string[]>().default([]),
});

export const insertTaskSchema = createInsertSchema(tasksTable).omit({ id: true });
export type InsertTask = z.infer<typeof insertTaskSchema>;
export type Task = typeof tasksTable.$inferSelect;
