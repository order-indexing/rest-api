# Ordinex WMS Backend (TypeScript)

REST API backend for **Ordinex Warehouse Distribution Management System (WMS)** — managing window film package orders, multi-counter non-film inventory stock, container box asset tracking, delivery trips, PDC receiving, material returns, inventory complaints, attachments, FCM push notifications, and audit trails between **1 Warehouse** and **multiple PDCs**.

## Tech Stack

- **Runtime & Framework:** Node.js, TypeScript, Express 5
- **Database, Auth & Storage:** Supabase (PostgreSQL 16, Supabase Auth, Supabase Storage)
- **Validation:** Zod v4
- **Push Notifications:** Firebase Admin SDK (FCM)
- **Testing & Quality:** Vitest, Supertest, ESLint, Prettier
- **Deployment:** Vercel (`vercel.json`)

## Quick Setup

1. **Copy environment template and configure credentials:**

   ```bash
   cp .env.example .env
   ```

   Required variables in `.env`:
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
   - `PORT` (default `3000`)
   - `SUPABASE_STORAGE_BUCKET_INVENTORY` (default `inventory-images`), `SUPABASE_STORAGE_BUCKET_PACKAGES` (default `package-images`), `SUPABASE_STORAGE_BUCKET_ATTACHMENTS` (default `wms-attachments`), `MAX_INVENTORY_IMAGE_SIZE_BYTES` (default `5242880`)
   - `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`

2. **Install dependencies:**

   ```bash
   npm install
   ```

3. **Run in development (auto-restart):**

   ```bash
   npm run dev
   ```

4. **Typecheck, lint, test, and build:**

   ```bash
   npm run typecheck
   npm run lint
   npm test
   npm run build
   npm start
   ```

## Available Scripts

| Script | Description |
|---|---|
| `npm run dev` | Run development server with `ts-node-dev` |
| `npm run typecheck` | Run `tsc --noEmit` |
| `npm run lint` | Run ESLint across `src/` |
| `npm run lint:fix` | Run ESLint with `--fix` |
| `npm run format` | Format files with Prettier |
| `npm test` | Run Vitest unit test suite (`vitest run src`) |
| `npm run build` | Compile TypeScript (`tsc && tsc-alias`) |
| `npm start` | Start compiled production server (`node dist/index.js`) |

## Documentation Index

| Document | Purpose |
|---|---|
| [`AGENTS.md`](./AGENTS.md) | Entry point & mandatory guardrails for AI coding agents |
| [`doc/PRD.md`](./doc/PRD.md) | Product Requirements Document (roles, workflows, state machines, functional requirements) |
| [`doc/ARCHITECTURE.md`](./doc/ARCHITECTURE.md) | System architecture, RBAC/scoping, Schema v1.0, PostgreSQL RPCs, storage & FCM design |
| [`doc/API_CONTRACT.md`](./doc/API_CONTRACT.md) | Canonical REST `/api/v1` API endpoints, role matrix, request/response schemas |
| [`doc/CONVENTIONS.md`](./doc/CONVENTIONS.md) | Coding conventions, 6-file module template, Zod v4, Vitest patterns, DoD |
| [`doc/database_documentation.md`](./doc/database_documentation.md) | Database design, triggers, views, and operational rules |
| [`doc/wms_database_schema.sql`](./doc/wms_database_schema.sql) | PostgreSQL DDL schema, triggers, views, functions, and policies |
