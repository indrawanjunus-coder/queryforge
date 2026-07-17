import { pgTable, serial, text, integer, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const rolesTable = pgTable("roles", {
  id: serial("id").primaryKey(),
  role: text("role").notNull(),
  desc: text("desc"),
  createdDate: timestamp("created_date").notNull().defaultNow(),
});

export const usersTable = pgTable("users", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  username: text("username").unique(),
  passwordHash: text("password_hash"),
  roleId: integer("role_id").notNull().references(() => rolesTable.id),
  createdDate: timestamp("created_date").notNull().defaultNow(),
  updatedDate: timestamp("updated_date").notNull().defaultNow(),
});

export const insertRoleSchema = createInsertSchema(rolesTable).omit({ id: true, createdDate: true });
export const insertUserSchema = createInsertSchema(usersTable).omit({ id: true, createdDate: true, updatedDate: true });

export type InsertRole = z.infer<typeof insertRoleSchema>;
export type InsertUser = z.infer<typeof insertUserSchema>;
export type Role = typeof rolesTable.$inferSelect;
export type User = typeof usersTable.$inferSelect;
