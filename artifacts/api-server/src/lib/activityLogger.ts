import { pool } from "@workspace/db";
import type { Request } from "express";

export interface LogParams {
  req?:        Request;
  userId?:     number | null;
  userName?:   string | null;
  action:      string;          // e.g. "LOGIN", "CREATE_REPORT"
  category:    "auth" | "report" | "user" | "role" | "database" | "settings" | "system";
  entityType?: string;          // e.g. "report", "user", "table"
  entityId?:   string | number | null;
  entityName?: string | null;
  details?:    Record<string, unknown>;
}

export async function logActivity(p: LogParams): Promise<void> {
  try {
    const userId   = p.userId   ?? p.req?.session?.userId   ?? null;
    const userName = p.userName ?? p.req?.session?.userName ?? null;
    const ip       = p.req
      ? (p.req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim()
        ?? p.req.socket.remoteAddress
        ?? null
      : null;

    await pool.query(
      `INSERT INTO activity_logs
         (user_id, user_name, action, category, entity_type, entity_id, entity_name, details, ip_address)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        userId,
        userName,
        p.action,
        p.category,
        p.entityType  ?? null,
        p.entityId != null ? String(p.entityId) : null,
        p.entityName  ?? null,
        p.details     ? JSON.stringify(p.details) : null,
        ip,
      ]
    );
  } catch (err) {
    // Never let logging break the main flow
    console.error("[activityLogger] Failed to log:", err);
  }
}
