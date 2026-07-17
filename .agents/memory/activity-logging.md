---
name: Activity logging
description: How activity logging is wired across the app — tables, helper, and which routes call it.
---

## Tables
- `activity_logs` — id, user_id, user_name, action, category, entity_type, entity_id, entity_name, details JSONB, ip_address, created_at
- `smtp_settings` — single-row config; GET never returns password field (only has_password boolean)

## Helper
`artifacts/api-server/src/lib/activityLogger.ts` — exports `logActivity(LogParams)`.
- Extracts userId/userName from `p.req.session` if not explicitly passed (needed for auth routes before session is set)
- Swallows errors silently so logging never breaks the main flow
- Call after a successful mutation, passing `req` for IP extraction

## Categories
`auth` | `report` | `user` | `role` | `database` | `settings` | `system`

## Routes that log
- auth.ts: LOGIN, LOGIN_FAILED, LOGOUT
- reports.ts: CREATE_REPORT, UPDATE_REPORT, DELETE_REPORT, RUN_REPORT, ASSIGN_REPORT
- users.ts: CREATE_USER, UPDATE_USER, DELETE_USER, RESET_PASSWORD, UPDATE_USER_REPORTS
- roles.ts: CREATE_ROLE, UPDATE_ROLE, DELETE_ROLE
- dbAdmin.ts: CREATE_TABLE, DROP_TABLE, ADD_COLUMN, DROP_COLUMN, IMPORT_CSV
- settings.ts: UPDATE_SMTP_SETTINGS, TEST_SMTP

**Why:** Never break the main request flow; wrap in try/catch inside the helper. Pass `req` so IP is captured automatically from X-Forwarded-For or socket.

**How to apply:** Import `logActivity` from `../lib/activityLogger`; call after every successful write, before `res.json(...)`.
