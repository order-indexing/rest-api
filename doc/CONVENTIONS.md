# Engineering & AI-Agent Conventions — Ordinex WMS Backend

Dokumen ini menetapkan standar kode, struktur modul, validasi, pengujian, dan alur kerja agar codebase konsisten saat dikembangkan oleh developer maupun AI coding agent.

---

## 1. Struktur Modul Standar (6 File per Modul)

Setiap fitur di `src/modules/<feature-kebab-case>/` wajib memiliki struktur berikut (mengacu pada `src/modules/_template/`):

```text
src/modules/<feature>/
├── <feature>.route.ts        # Express router, requireAuth, requireRole, rate limiter
├── <feature>.controller.ts   # Request parsing, Zod validation, HTTP status & JSON response
├── <feature>.service.ts      # Named exported functions: seluruh bisnis logic, DB/RPC, FCM
├── <feature>.schema.ts       # Zod v4 schemas + exported DTO types (z.infer<typeof ...>)
├── <feature>.interface.ts    # TypeScript interfaces untuk entity, filter, & response
└── <feature>.test.ts         # Vitest + Supertest unit/integration tests
```

> **Aturan Keras:**
> - **Jangan** letakkan query `supabase.from(...)` atau `supabase.rpc(...)` di dalam `*.controller.ts` ataupun `*.route.ts`.
> - **Jangan** gunakan pola `class XService { static ... }`. Semua service module baru maupun hasil refactor wajib memakai **named exported functions**.

---

## 2. Pola Penulisan Service, Controller, & Error Handling

### 2.1 `AppError` & Global Error Middleware (`src/middlewares/error.middleware.ts`)
Gunakan `AppError` di layer service untuk memisahkan error bisnis (`400`, `403`, `404`, `409`, `422`) dari error sistem (`500`):

```typescript
export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}
```

### 2.2 Pola Controller Standar (Zod v4)
Perhatikan bahwa proyek ini menggunakan **`zod@^4.4.3`** yang menyimpan array error di **`error.issues`** (bukan `error.errors`):

```typescript
import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import * as exampleService from './example.service';
import { createExampleSchema } from './example.schema';

export const createExample = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = createExampleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validasi gagal',
        details: parsed.error.issues,
      });
    }

    const data = await exampleService.createExample(parsed.data, req.user!.id);
    return res.status(201).json({
      message: 'Berhasil membuat data',
      data,
    });
  } catch (error) {
    next(error);
  }
};
```

### 2.3 Pola Service Standar (Exported Functions + RPC)
```typescript
import { supabase } from '../../config/supabase';
import { AppError } from '../../middlewares/error.middleware';
import { CreateExampleDTO } from './example.schema';

export async function createExample(payload: CreateExampleDTO, userId: string) {
  const { data, error } = await supabase.rpc('fn_create_example', {
    p_name: payload.name,
    p_user_id: userId,
  });

  if (error) {
    throw new AppError(400, `Gagal membuat data: ${error.message}`);
  }

  return data;
}
```

---

## 3. Aturan Validasi, Database, & Audit Trail

1. **Validasi UUID Parameter (`:id`, `:stopId`, dll.):** Validasi format UUID di controller/middleware sebelum memanggil PostgreSQL agar tidak memicu error syntax UUID 500.
2. **Audit Trail & `app.current_user_id`:**
   - Semua mutasi kritikal (approval, packing, box return, delivery, receiving, material return, stock movement, inventory complaint) wajib memanggil RPC PostgreSQL dengan `p_user_id` sehingga DB trigger mencatat `audit_logs.user_id` dan `container_box_movements.moved_by` secara atomik.
   - Jangan memanggil `logAudit()` manual pada operasi yang sudah memiliki trigger `audit_logs` agar tidak terjadi duplikasi baris audit. `logAudit()` hanya dipanggil pada `POST /api/v1/auth/login-audit`.
3. **Larangan Query Berbahaya:**
   - Jangan pernah memfilter `.is('deleted_at', null)` pada tabel yang tidak memiliki kolom `deleted_at` (`trip_stops`, `order_box_usages`, `order_box_contents`, `order_box_returns`, `order_receivings`, `material_returns`, `inventory_stock_movements`, `attachments`).
   - Jangan melakukan `UPDATE container_boxes` langsung untuk mengubah `status` atau `current_counter_id`; selalu gunakan `fn_admin_update_box_status` atau RPC workflow terkait.
4. **Pagination Default:** Endpoint daftar data transaksi/historis yang volumenya besar (`users`, `orders`, `boxes`, `boxes/history`, `boxes/usage-history`, `deliveries/trips`, `material-returns`, `inventory-complaints`, `inventory-items/:id/movements`, `audit-logs`) wajib mendukung `page` (default `1`) dan `limit` (default `20`, max `100`).

---

## 4. Konvensi Penamaan

| Elemen | Konvensi | Contoh |
|---|---|---|
| Folder modul & nama file | `kebab-case` | `material-returns/material-return.service.ts` |
| Route URL | `kebab-case` plural | `/api/v1/material-returns`, `/api/v1/inventory-complaints` |
| Kolom DB & JSON payload API | `snake_case` | `counter_id`, `requested_quantity`, `estimated_departure` |
| Fungsi & variabel TypeScript | `camelCase` | `verifyOrderPacking`, `getAvailableBoxesForReturn` |
| Types, Interfaces, `AppError` | `PascalCase` | `MaterialReturn`, `CreateReceivingDTO` |
| Role codes & DB ENUM values | `SCREAMING_SNAKE_CASE` | `PDC_STAFF`, `READY_TO_SHIP`, `PARTIAL_DELIVERED` |
| PostgreSQL RPC functions | `fn_<snake_case>` | `fn_verify_box_return`, `fn_approve_order` |

---

## 5. Standar Testing (Vitest + Supertest)

Setiap modul wajib memiliki `<feature>.test.ts` yang memverifikasi minimal:
1. **Happy path** tiap endpoint beserta struktur response `{ message, data, pagination? }`.
2. **Validasi input (400):** Payload tidak valid mengembalikan `details` dari Zod `error.issues`.
3. **Autentikasi (401) & RBAC (403):** Role yang tidak berhak, user non-aktif/belum di-approve, maupun konteks `CHECKER` yang salah (`WAREHOUSE` vs `PDC`) ditolak `403`.
4. **Resource Scoping (403):** `PDC_STAFF` / `PDC CHECKER` mengakses counter lain, dan `DRIVER` mengakses trip driver lain ditolak `403`.
5. **Aturan Bisnis (409 / 422):** State transition ilegal, double backorder, stok kurang, attachment wajib belum diunggah, armada terikat trip, dan `supabase.rpc(...)` dipanggil dengan `p_user_id` yang benar.

**Aturan Mock:** Gunakan relative module path (`vi.mock('../../config/supabase', ...)`) dan mock Firebase Admin agar test deterministik, cepat, dan tidak bergantung jaringan eksternal. Jangan gunakan `@/*` path alias.

---

## 6. Git, Bruno, & Definition of Done (DoD)

- **Conventional Commits:**
  - `feat(<scope>): ...` untuk fitur baru
  - `fix(<scope>): ...` untuk perbaikan bug
  - `refactor(<scope>): ...` untuk restrukturisasi modul tanpa ubah perilaku
  - `docs(<scope>): ...` untuk dokumentasi & Bruno
  - `chore(<scope>): ...` untuk konfigurasi/dependencies
- **Bruno Collection (`bruno/`):** Setiap penambahan, perubahan payload/role, atau penghapusan endpoint wajib diikuti pembaruan file `.bru`. Jangan pernah commit token JWT asli di `bruno/environments/`.
- **Definition of Done (DoD):**
  1. `npm run typecheck` lulus (0 error)
  2. `npm run lint` lulus (0 error/warning)
  3. `npm test` seluruh test lulus
  4. `npm run build` sukses mengompilasi `dist/`
  5. `doc/API_CONTRACT.md`, `doc/database_documentation.md`, `doc/wms_database_schema.sql`, dan `bruno/` sinkron
