---
name: Auth & RBAC setup
description: How authentication and role-based access is implemented and how to seed passwords
---

## Auth approach
- `bcryptjs` + `express-session` (memory store) in `artifacts/api-server`
- Session type augmented in `artifacts/api-server/src/session.d.ts`
- Auth routes at `GET/POST /api/auth/me|login|logout`
- Middleware: `requireAuth`, `requireRole(...roles)` in `src/middleware/requireAuth.ts`

## Role hierarchy
- Admin: full access + DB management (create/drop tables/columns, import CSV)
- Manager: create/edit/delete reports + assign to users
- Analyst/Viewer: see only reports assigned to them via `report_assignments` table

## Seeding passwords
**Why:** `tsx` is not in api-server's local node_modules or the pnpm workspace root bin.
**How to apply:** Use `/home/runner/workspace/scripts/node_modules/.bin/tsx <script.ts>` to run TypeScript seed scripts that import `@workspace/db`.
Password for all seed users: `password123`

## Username format
`firstname.lastname` all lowercase — e.g. `budi.santoso`, `siti.rahayu`

## DB admin routes
Mounted at `/api/db-admin/*` — only accessible with Admin role.
Protected system tables: users, roles, reports, report_runs, report_assignments.
