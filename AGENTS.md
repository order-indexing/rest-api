# AGENTS.md — AI Coding Agent Contract (Ordinex WMS Backend)

> **Purpose:** This file is the primary operational contract for any AI coding agent working on `ordinex/Backend`. Read this file before modifying code, SQL schemas, or API contracts.

## 1. Project Identity & Stack

- **Product:** Ordinex Warehouse Distribution Management System (WMS) Backend API — distribution of window film packages (`packages`, `film_products`), non-film inventory items (`inventory_items`), reusable `container_boxes`, delivery trips, receiving, material returns, and inventory complaints between **1 central Warehouse** and **multiple PDCs (Point of Distribution Counters)**.
- **Runtime & Framework:** Node.js + TypeScript (`5.3.x`, strict mode) + Express `5.x` (`CommonJS`, standard relative imports).
- **Database & Auth:** Supabase (PostgreSQL 16 + Supabase Auth + Supabase Storage). Backend connects via `@supabase/supabase-js` using `SUPABASE_SERVICE_ROLE_KEY`.
- **Notifications:** Firebase Admin SDK (`firebase-admin`) for FCM push notifications.
- **Validation & Testing:** Zod `4.x` (`zod@^4.4.3`), Vitest `4.x`, Supertest, ESLint + Prettier.
- **Deployment:** Vercel Serverless (`vercel.json` using native `framework: "express"` preset with entrypoint `src/index.ts` & default export `app`).

---

## 2. Documentation Map (Source of Truth)

| Document | Role | When to Read |
|---|---|---|
| [`README.md`](./README.md) | Setup, scripts, environment overview | Onboarding / environment setup |
| [`doc/PRD.md`](./doc/PRD.md) | Business requirements, 6 roles, workflows, state machines, notification matrix | Any feature design or business rule question |
| [`doc/ARCHITECTURE.md`](./doc/ARCHITECTURE.md) | System layering, RBAC/scoping, Schema v1.0, PostgreSQL RPC & audit strategy, storage | Changing DB, auth, RPCs, storage, or cross-module flows |
| [`doc/API_CONTRACT.md`](./doc/API_CONTRACT.md) | Canonical REST `/api/v1` endpoints, role permissions, payloads, error codes | Adding/editing routes, controllers, schemas, or Bruno collections |
| [`doc/CONVENTIONS.md`](./doc/CONVENTIONS.md) | 6-file module template, exported-function services, Zod v4 patterns, Vitest rules, DoD | Before writing any code or test |
| [`doc/database_documentation.md`](./doc/database_documentation.md) | Detailed PostgreSQL table, trigger, view, and business-rule documentation | Working on SQL triggers/views/functions |
| [`doc/wms_database_schema.sql`](./doc/wms_database_schema.sql) | Executable PostgreSQL DDL, triggers, views, RPCs, and RLS policies | Any schema/RPC/trigger change |

> **Source of Truth (v1.0):**
> Always treat `doc/PRD.md`, `doc/ARCHITECTURE.md`, and `doc/API_CONTRACT.md` as the **canonical API v1.0 specification** while keeping code, tests, Bruno collection, and `doc/wms_database_schema.sql` in sync together.

---

## 3. Roles & Counter Assignment Quick Reference (6 Final Roles)

| Role Code | `user_counters` Rule | Core Domain Scope |
|---|---|---|
| `SUPER_ADMIN` | No counter required (global) | Master data CRUD, approve/activate new users + assign roles/counters, read `audit_logs`, full override |
| `SUPERVISOR` | `WAREHOUSE` | Oversees all PDCs; approves/rejects `PENDING` orders (may adjust qty w/ confirmation notes before approve); resolves `material_returns` after `RECEIVED_AT_WAREHOUSE`; resolves `inventory_complaints` |
| `PDC_STAFF` | `PDC` (1 or more PDCs) | Scoped to assigned PDC(s): views packages/orders, creates/edits/deletes `PENDING` orders, manual Backorder button, batch Box Returns & cancel, Material Returns (optional boxes + mandatory photo), Inventory Complaints (mandatory photo), records PDC stock `USAGE_OUT` |
| `WAREHOUSE_STAFF` | `WAREHOUSE` (single) | Processes `APPROVED -> PROCESSING` orders, packs film into Container Boxes, schedules & manages Delivery Trips (`PLANNED`, assign/unassign orders, cancel trip), verifies returned boxes, confirms `material_returns` received, Warehouse `RESTOCK_IN` & stock adjustments, manual box status updates via RPC |
| `DRIVER` | `WAREHOUSE` | Views own trips, starts trips (`PLANNED -> ONGOING`), marks stops `ARRIVED` & `COMPLETED` sequentially, batch 1-step Box Return pickup (`POST /api/v1/deliveries/stops/:stopId/box-pickups`), Material Return pickup at PDC stops |
| `CHECKER` | `WAREHOUSE` **OR** `PDC` (multiple PDCs allowed) | Context-dependent QC & verification:<br>• **@ `WAREHOUSE`:** Inspects packed orders & verifies readiness (`PROCESSING -> READY_TO_SHIP`, 100% film packed).<br>• **@ `PDC`:** Inspects delivered goods at assigned PDC(s) & submits Receiving (`DELIVERY -> DELIVERED \| PARTIAL_DELIVERED`, mandatory photo on `PARTIAL_DELIVERED`). |

---

## 4. Hard Rules (Never Violate)

1. **Strict 6-File Module Layout & Exported-Function Services:**
   Every module under `src/modules/<feature>/` must use `*.route.ts`, `*.controller.ts`, `*.service.ts`, `*.schema.ts`, `*.interface.ts`, and `*.test.ts`.
   - **NEVER** put Supabase queries or business logic directly inside `*.controller.ts`.
   - **ALWAYS** write service functions as **named exported functions** (matching `_template` and `notifications`), not `class XService { static ... }`.
   - **ALWAYS** use relative imports inside `src/` (`../../config/supabase`, etc. — **NEVER** use `@/*` path aliases, so Vercel's native `framework: "express"` compilation runs cleanly without `MODULE_NOT_FOUND`).
2. **Zod v4 Error Shape:**
   This project uses `zod@^4.4.3`. **ALWAYS** access `error.issues` (never `error.errors`, which is `undefined` in Zod v4).
3. **Database Integrity, RPCs, & `app.current_user_id`:**
   - **NEVER** bypass DB rules or write direct `UPDATE container_boxes` for status/location changes — always use `fn_admin_update_box_status` or workflow RPCs.
   - **NEVER** filter `.is('deleted_at', null)` on `trip_stops` (that column does not exist in `trip_stops`).
   - **ALWAYS** execute critical multi-table mutations through PostgreSQL RPCs that call `PERFORM set_config('app.current_user_id', p_user_id::text, true);` so DB triggers populate `audit_logs.user_id` and `container_box_movements.moved_by` without duplicate `logAudit()` inserts.
4. **Enforce RBAC + Resource Scoping Everywhere:**
   - `requireAuth` must reject users with `is_active = false`, `deleted_at IS NOT NULL`, or `role_id IS NULL`.
   - `PDC_STAFF` and `PDC CHECKER` endpoints must verify `user_counters` membership for the target `counter_id`.
   - `WAREHOUSE CHECKER` actions must verify the user is assigned to a `WAREHOUSE` counter (and `PDC CHECKER` to the target `PDC` counter).
   - `DRIVER` endpoints must restrict access to trips where `driver_id = req.user.id`.
5. **Independent Box Return & Canonical Pickup:**
   - `order_box_returns` is independent of Orders — **NEVER** accept `box_return_ids` on `POST/PATCH /api/v1/orders`.
   - **ONLY** use `POST /api/v1/deliveries/stops/:stopId/box-pickups` for 1-step batch Box Return pickup (`DRIVER`, `SUPER_ADMIN`).
6. **Mandatory Photo Integrity (`attachments`):**
   - `order_receivings` with `PARTIAL_DELIVERED`, all `material_returns`, and all `inventory_complaints` **MUST** verify at least 1 uploaded image (`image/jpeg|png|webp`, `<= 5 MB`) in Supabase Storage before creating the record. Never allow deleting the last photo on those records.
7. **Sync Contracts & Hygiene:**
   - Any endpoint, role, or schema change must update `doc/wms_database_schema.sql`, `doc/database_documentation.md`, `doc/API_CONTRACT.md`, `bruno/`, and Vitest tests in the same task.
   - Never commit `.env`, JWT tokens, or private keys (`bruno/environments/` secrets must stay sanitized).

---

## 5. Standard Commands & Verification Checklist

```bash
npm run dev        # Start local dev server (ts-node-dev)
npm run typecheck  # TypeScript strict check (tsc --noEmit)
npm run lint       # ESLint check across src/
npm run lint:fix   # Auto-fix ESLint issues
npm run format     # Prettier format src/
npm test           # Run Vitest unit tests (vitest run src)
npm run build      # Compile TypeScript (tsc)
```

Before finishing any coding task, **ALL** of these must pass with zero errors:
- [ ] `npm run typecheck`
- [ ] `npm run lint`
- [ ] `npm test`
- [ ] `npm run build`
- [ ] New/changed endpoints reflected in `doc/API_CONTRACT.md` and `bruno/`
- [ ] New/changed tables, columns, triggers, or RPCs reflected in `doc/wms_database_schema.sql` and `doc/database_documentation.md`
