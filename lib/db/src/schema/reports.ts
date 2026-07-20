import { pgTable, serial, text, integer, timestamp, jsonb, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const reportsTable = pgTable("reports", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  tables: jsonb("tables").notNull().$type<ReportTableConfig[]>().default([]),
  joins: jsonb("joins").notNull().$type<ReportJoin[]>().default([]),
  fields: jsonb("fields").notNull().$type<ReportField[]>().default([]),
  formulas: jsonb("formulas").notNull().$type<ReportFormula[]>().default([]),
  filters: jsonb("filters").notNull().$type<ReportFilter[]>().default([]),
  runtimeFilters: jsonb("runtime_filters").notNull().$type<ReportRuntimeFilter[]>().default([]),
  sortBy: text("sort_by"),
  sortDir: text("sort_dir"),
  limitRows: integer("limit_rows"),
  layoutConfig: jsonb("layout_config").$type<ReportLayoutConfig | null>(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const reportRunsTable = pgTable("report_runs", {
  id: serial("id").primaryKey(),
  reportId: integer("report_id").notNull().references(() => reportsTable.id, { onDelete: "cascade" }),
  executedAt: timestamp("executed_at").notNull().defaultNow(),
  rowCount: integer("row_count").notNull().default(0),
  executionMs: integer("execution_ms").notNull().default(0),
  success: boolean("success").notNull().default(true),
  error: text("error"),
});

export const insertReportSchema = createInsertSchema(reportsTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertReport = z.infer<typeof insertReportSchema>;
export type Report = typeof reportsTable.$inferSelect;
export type ReportRun = typeof reportRunsTable.$inferSelect;

// Type interfaces for JSONB fields
export interface ReportTableConfig {
  tableName: string;
  alias: string;
  schemaName?: string;
}

export interface ReportJoin {
  fromAlias: string;
  fromColumn: string;
  toAlias: string;
  toColumn: string;
  joinType: "INNER" | "LEFT" | "RIGHT" | "FULL";
}

export interface ReportField {
  tableAlias: string;
  columnName: string;
  alias: string;
  visible?: boolean;
  aggregation?: "SUM" | "COUNT" | "AVG" | "MIN" | "MAX" | null;
}

export interface ReportFormula {
  name: string;
  expression: string;
  alias: string;
}

export interface ReportFilter {
  tableAlias: string;
  columnName: string;
  operator: "=" | "!=" | ">" | "<" | ">=" | "<=" | "LIKE" | "IN" | "IS NULL" | "IS NOT NULL";
  value: string | null;
}

export type ReportRuntimeFilterKind = "field" | "date-range" | "month-year";
// ── Layout Config Types ──────────────────────────────────────────────────────
export type LayoutElementType = 'column' | 'static-text' | 'logo' | 'divider' | 'spacer' | 'print-date';

export interface LayoutColumnElement {
  id: string; type: 'column';
  columnKey: string; label?: string;
  align?: 'left' | 'center' | 'right';
  format?: 'text' | 'number' | 'decimal2';
  width?: number;
}
export interface LayoutStaticTextElement {
  id: string; type: 'static-text';
  text: string; bold?: boolean;
  size?: 'sm' | 'base' | 'lg' | 'xl';
}
export interface LayoutLogoElement {
  id: string; type: 'logo';
  dataUrl?: string; height?: number;
  align?: 'left' | 'center' | 'right';
}
export interface LayoutDividerElement  { id: string; type: 'divider'; }
export interface LayoutSpacerElement   { id: string; type: 'spacer'; height?: number; }
export interface LayoutPrintDateElement { id: string; type: 'print-date'; label?: string; }

export type LayoutElement =
  | LayoutColumnElement | LayoutStaticTextElement | LayoutLogoElement
  | LayoutDividerElement | LayoutSpacerElement | LayoutPrintDateElement;

export interface ReportLayoutConfig { elements: LayoutElement[]; }

export interface ReportRuntimeFilter {
  id: string;
  label: string;
  tableAlias: string;
  columnName: string;
  filterKind: ReportRuntimeFilterKind;
  operator?: "=" | "!=" | ">" | "<" | ">=" | "<=" | "LIKE" | "IN";
  required?: boolean;
}
