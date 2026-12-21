# System & Database Architecture — Ordinex WMS Backend

- **Versi Sistem:** 1.0 (API `/api/v1`)
- **Referensi Produk:** [`doc/PRD.md`](./PRD.md)
- **Schema SQL:** [`doc/wms_database_schema.sql`](./wms_database_schema.sql)

---

## 1. Arsitektur Sistem & Tech Stack

```mermaid
flowchart TB
    FE["Web Admin / Gudang / PDC & Mobile Driver / Checker"] -->|"HTTPS + Bearer JWT (Supabase Auth)"| API["Express 5 REST API (Vercel Serverless / Node.js)"]
    FE -->|"Direct Binary Upload via Signed URL"| ST["Supabase Storage (inventory-images, wms-attachments)"]
    API -->|"supabase.auth.getUser(token)"| AUTH["Supabase Auth"]
    API -->|"Service Role Key: PostgREST Queries & PostgreSQL RPCs"| DB["PostgreSQL 16 (Triggers, Views, Sequences, RLS Default-Deny)"]
    API -->|"Create Signed Upload URL / Verify & Delete Object"| ST
    API -->|"firebase-admin Multicast"| FCM["Firebase Cloud Messaging (FCM)"]
```

- **Backend Framework:** Express `5.2.x` + TypeScript `5.3.x` (`CommonJS`, relative imports standar).
- **Database Access:** `@supabase/supabase-js` menggunakan `SUPABASE_SERVICE_ROLE_KEY`. Semua operasi transaksi lintas-tabel dan mutasi kritikal berjalan melalui **PostgreSQL RPC (`supabase.rpc(...)`)** untuk menjamin atomisitas ACID sekaligus menginjeksi `app.current_user_id`.
- **Deployment:** Vercel (`vercel.json` menggunakan preset native `framework: "express"` dengan entrypoint `src/index.ts` & export default `app`).

---

## 2. Struktur Direktori & Layering

```text
src/
├── index.ts                      # Express bootstrap: CORS, JSON parser, route mounting, 404 & global error handler
├── config/
│   ├── supabase.ts               # Supabase client (service role)
│   ├── storage.ts                # Bucket config (inventory-images & wms-attachments), MIME & size limits
│   └── firebase.ts               # Firebase Admin initialization
├── middlewares/
│   ├── auth.middleware.ts        # requireAuth, requireRole, requireCounterAccess, requireCheckerContext
│   ├── rate-limit.middleware.ts  # Rate limiter untuk signed upload URL
│   └── error.middleware.ts       # AppError class, 404 handler, global error handler (termasuk ZodError issues)
├── utils/
│   ├── audit-logger.ts           # Khusus aksi LOGIN (mutasi data tercatat via DB triggers + RPC app.current_user_id)
│   ├── pagination.ts             # Helper parse page/limit & format metadata pagination
│   └── validate.ts               # Helper validasi UUID & Zod v4 parsing
└── modules/
    ├── _template/                # Referensi resmi struktur 6-file
    ├── auth/
    ├── users/
    ├── roles/
    ├── delivery-locations/
    ├── counters/
    ├── vehicles/
    ├── film-products/
    ├── packages/
    ├── inventory-items/          # Master, image upload, stok multi-counter, restok, usage, adjustment
    ├── fleet-vehicles/
    ├── boxes/                    # Master box, box returns (batch & cancel), 360 tracking & history
    ├── orders/                   # Order CRUD, approve (+qty adjust), reject, process, packing, verify-packing, backorder
    ├── deliveries/               # Trips, stops (arrive/complete), assign/unassign order, batch box & material pickup
    ├── receivings/               # Konfirmasi penerimaan PDC oleh CHECKER @ PDC + foto wajib PARTIAL_DELIVERED
    ├── material-returns/         # Pengajuan retur film, optional container boxes, confirm received, resolve
    ├── inventory-complaints/     # Komplain item inventory PDC + foto wajib + resolve oleh Supervisor
    ├── attachments/              # Polymorphic signed upload URL, verify/confirm, list, delete
    ├── notifications/            # Device tokens & event-driven FCM dispatcher
    └── audit-logs/               # Read-only query audit_logs untuk SUPER_ADMIN
```

**Aturan Layering:**
- `*.route.ts`: Middleware (`requireAuth`, `requireRole`, rate limiter) dan mapping path ke controller.
- `*.controller.ts`: Parsing & validasi input via Zod (`*.schema.ts`), pengecekan konteks user/scoping awal, pemanggilan `*.service.ts`, dan formatting HTTP response. **Dilarang** mengakses `supabase` secara langsung di controller.
- `*.service.ts`: Seluruh logika bisnis, pemanggilan RPC/query Supabase, orkestrasi notifikasi non-blocking, dan pelemparan `AppError(statusCode, message)`. Ditulis sebagai **named exported functions**.

---

## 3. Model Autentikasi, RBAC, & Scoping

### 3.1 `requireAuth` (`src/middlewares/auth.middleware.ts`)
1. Ekstrak Bearer token dari header `Authorization` → verifikasi via `supabase.auth.getUser(token)`.
2. Ambil profil dari `public.users` beserta `role:roles(id, code, name)` dan `counters:user_counters(counter_id, is_primary, counter:counters(id, type, code, name, location_id))` dengan syarat:
   - `deleted_at IS NULL`
   - `is_active === true`
   - `role_id !== null` dan `role` aktif
3. Jika user belum disetujui (`is_active === false` atau `role_id === null`), kembalikan **`403 Forbidden`** (`"Akun belum aktif atau menunggu persetujuan Super Admin"`).

### 3.2 Aturan Scoping per Role

| Role | Mekanisme Scoping |
|---|---|
| `SUPER_ADMIN` | Akses global lintas semua counter. |
| `SUPERVISOR` | Ditugaskan di `WAREHOUSE`; berwenang approve/reject order, resolve `material_returns`, & resolve `inventory_complaints` lintas seluruh PDC. |
| `PDC_STAFF` | Wajib punya minimal 1 baris di `user_counters` bertipe `PDC`. Ter-scope ketat pada `counter_id` / `location_id` PDC-nya untuk Order, Package, Box (`AT_PDC`/usage/return), Material Return, Inventory Stock Usage/Movement, Inventory Complaint, Delivery Trip (hanya trip yang mengunjungi lokasinya + filter child array ke counter-nya), Fleet Vehicle detail (`GET /api/v1/fleet-vehicles/:id` scoped ke armada yang mengunjungi lokasinya), dan Attachment. Diblokir dari master `delivery-locations`, `counters`, `vehicles`, dan `film-products`. |
| `WAREHOUSE_STAFF` | Ditugaskan ke 1 counter `WAREHOUSE`. Mengelola packing, Delivery Trip (+ `GET /api/v1/deliveries/drivers`), verifikasi Box Return, konfirmasi terima Material Return, restok/adjustment stok Warehouse, dan status manual Box. |
| `DRIVER` | Ditugaskan ke `WAREHOUSE`. Ter-scope ketat ke trip miliknya (`driver_id === req.user.id`), Order pada trip-nya, Box pada trip & antrean return di stop trip-nya, serta pickup box/retur pada stop trip-nya. Diblokir dari `vehicles`, `film-products`, `packages`, `inventory-items`, `material-returns`, serta global/detail box history & tracking. |
| `CHECKER` | **Context-Based Scoping:**<br>• **Warehouse Checker** (`user_counters` bertipe `WAREHOUSE`): memverifikasi packing (`PATCH /api/v1/orders/:id/verify-packing`), akses `film-products` & `boxes/history`, serta `GET /api/v1/counters` dengan field `location` & `location_id` disembunyikan agar lokasi fisik PDC tetap privat. Diblokir dari `delivery-locations`, `packages`, `fleet-vehicles`, dan `inventory-items/:id/movements`.<br>• **PDC Checker** (`user_counters` bertipe `PDC`): memverifikasi fisik pengiriman & submit `POST /api/v1/receivings` khusus untuk `counter_id` PDC tempatnya ditugaskan; ter-scope ke counter/lokasi PDC miliknya untuk `packages`, `orders`, `boxes` (`/:id/tracking` & detail box), `deliveries`, `fleet-vehicles/:id`, `material-returns`, dan `attachments`. Diblokir dari `delivery-locations`, `counters`, `vehicles`, `film-products`, `inventory-items/:id/movements`, dan global `boxes/history`.<br>• Satu akun `CHECKER` **tidak boleh** di-assign ke `WAREHOUSE` dan `PDC` secara bersamaan (dijaga trigger DB). |

---

## 4. Blueprint Database Schema v1.0

### 4.1 ENUM Types
| ENUM | Nilai |
|---|---|
| `order_status` | `PENDING`, `APPROVED`, `REJECTED`, `PROCESSING`, `READY_TO_SHIP`, `SCHEDULED`, `DELIVERY`, `DELIVERED`, `PARTIAL_DELIVERED`. |
| `box_return_status` | `PENDING`, `RETURNED`, `CANCELLED`. |
| `order_type` | `REGULAR`, `BACKORDER`, `REPLACEMENT`. |
| `stock_movement_type` | `RESTOCK_IN`, `ORDER_OUT`, `ORDER_IN`, `USAGE_OUT`, `ADJUSTMENT`. |
| `complaint_status` | `PENDING`, `WILL_REPLACE`, `STOCK_ADJUSTMENT`, `REJECTED`. |
| `audit_action` | `CREATE`, `UPDATE`, `DELETE`, `APPROVE`, `REJECT`, `PROCESS`, `VERIFY_PACKING`, `SCHEDULE`, `DELIVERY`, `RECEIVING`, `RETURN_BOX`, `RETURN_MATERIAL`, `INVENTORY_COMPLAINT`, `STOCK_MOVEMENT`, `CANCEL`, `LOGIN`. |

### 4.2 Struktur Tabel Inti
1. **`roles`:** 6 role final (`PDC_STAFF`, `SUPERVISOR`, `WAREHOUSE_STAFF`, `DRIVER`, `CHECKER`, `SUPER_ADMIN`).
2. **`users`:** `role_id` nullable & `is_active DEFAULT FALSE` saat registrasi awal, dilengkapi `approved_by`, `approved_at`, constraint `chk_users_active_requires_role`, serta trigger `trg_validate_user_counter_role` & `trg_validate_role_change_counter_compatibility` (`CHECKER` dilarang campuran `WAREHOUSE` + `PDC`).
3. **`orders`:** mendukung `order_type` (`REGULAR`, `BACKORDER`, `REPLACEMENT`), status `READY_TO_SHIP` (`verified_by`/`verified_at`), partial unique index `uq_orders_single_backorder` pencegah double backorder, serta transisi balik `SCHEDULED → READY_TO_SHIP`.
4. **`order_film_details` & `order_inventory_details`:** menyimpan `requested_quantity` asli dan `adjustment_notes` bila Supervisor menyesuaikan kuantitas sebelum `APPROVE`.
5. **`order_box_returns`:** siklus independen tanpa `order_id`, mendukung pembatalan (`cancelled_by`, `cancelled_at`, generated status `CANCELLED`), dan partial unique index `WHERE returned_at IS NULL AND cancelled_at IS NULL`.
6. **`container_box_movements`:** mencakup `order_id`, `trip_id`, `material_return_id`, `moved_by` untuk pelacakan aset 360°.
7. **`attachments`:** constraint `CHECK (module_name IN ('order_receivings', 'material_returns', 'inventory_complaints'))` + `storage_path TEXT NOT NULL`.

### 4.3 Tabel Pendukung & Operasional Tambahan
1. **`document_sequences`**: `(doc_type VARCHAR(10), counter_id UUID, seq_date DATE, last_seq INTEGER, PRIMARY KEY (doc_type, counter_id, seq_date))` — dipakai oleh `fn_next_document_number(p_doc_type, p_counter_id, p_counter_code)` dengan reset **bulanan per counter** zona waktu `Asia/Jakarta` (WIB) untuk menghasilkan `ORD/{COUNTER}/{YYYYMM}/{0001}`, `RET/...`, `CMP/...` secara atomik tanpa race condition.
2. **`counter_inventory_stocks`**: `(id, counter_id, inventory_item_id, stock_quantity NUMERIC(12,2) >= 0, updated_at, UNIQUE(counter_id, inventory_item_id))`.
3. **`inventory_stock_movements`**: `(id, counter_id, inventory_item_id, movement_type stock_movement_type, quantity_delta NUMERIC(12,2), balance_after NUMERIC(12,2), order_id, inventory_complaint_id, notes, created_by, created_at)`.
4. **`material_return_boxes`**: `(id, material_return_id REFERENCES material_returns(id) ON DELETE CASCADE, container_box_id REFERENCES container_boxes(id), UNIQUE(material_return_id, container_box_id))` + trigger anti-konflik dengan `order_box_returns` `PENDING` atau retur material aktif lain.
5. **`inventory_complaints`**: `(id, complaint_number, order_id, order_inventory_detail_id, counter_id, requested_by, quantity_affected, reason, notes, status complaint_status, resolution_notes, resolved_by, resolved_at, replacement_order_id, created_at, updated_at)`.

### 4.4 Trigger Integritas & Views
- **Cascade soft-delete `packages`:** `trg_validate_package_position_parents_active` membolehkan soft-delete `package_positions` saat parent `packages` di-soft-delete.
- **Proteksi soft-delete Counter & Location:** Trigger `BEFORE UPDATE` pada `counters` & `delivery_locations` menolak pengisian `deleted_at` jika masih ada Order aktif (`NOT IN ('DELIVERED', 'PARTIAL_DELIVERED', 'REJECTED')`), Container Box aktif (`deleted_at IS NULL`), Material Return aktif (`PENDING`, `IN_TRANSIT`), atau Inventory Complaint `PENDING`.
- **Proteksi Armada:** Trigger pada `fleet_vehicles` menolak `is_active = false` atau `deleted_at IS NOT NULL` jika terikat trip `PLANNED` atau `ONGOING`.
- **Trip & Stop Sequencing (`PENDING → ONGOING → ARRIVED → COMPLETED | CANCELLED`):**
  - Trigger `sync_trip_stops_on_trip_start` (`AFTER UPDATE` pada `delivery_trips`): saat trip berubah ke `ONGOING`, seluruh `trip_stops` serentak mengisi `started_at` sehingga status generated berubah `PENDING → ONGOING`.
  - Trigger pada `trip_stops`: menolak perubahan pada stop `CANCELLED`, mewajibkan trip & stop `ONGOING` (`started_at IS NOT NULL`) saat `arrived_at` diisi, serta mencegah `arrived_at` diisi jika stop dengan `sequence_number` lebih kecil pada trip yang sama belum `COMPLETED`.
  - Trigger pada `trip_stops`: mencegah `completed_at` diisi jika masih ada `trip_stop_orders` aktif di stop tersebut yang status order-nya belum `DELIVERED`/`PARTIAL_DELIVERED`.
  - Trigger `AFTER UPDATE` pada `trip_stops`: jika seluruh stop aktif (`cancelled_at IS NULL`) pada `trip_id` sudah `COMPLETED`, otomatis update `delivery_trips.status = 'COMPLETED'`.
- **Release Trip on Cancel:** Saat `delivery_trips.status` → `CANCELLED`, ubah seluruh `trip_stops` belum selesai menjadi `CANCELLED` (`cancelled_at`), kembalikan seluruh Order di trip itu dari `SCHEDULED → READY_TO_SHIP`, soft-delete `trip_stop_orders`, `trip_stop_box_pickups`, `trip_stop_material_returns`, dan kembalikan `material_returns` ke `PENDING`.
- **Views (`security_invoker = on`):** `v_order_item_fulfillment`, `v_box_history`, `v_box_usage_history`, `v_box_return_usage_history`.

### 4.5 Kebijakan RLS (Row Level Security)
Karena seluruh akses data berasal dari Express Backend menggunakan `SUPABASE_SERVICE_ROLE_KEY`, seluruh tabel di `public` mengaktifkan `ALTER TABLE <name> ENABLE ROW LEVEL SECURITY;` tanpa policy permissive untuk `anon` atau `authenticated` (kebijakan **default-deny** terhadap akses PostgREST langsung dari klien).

---

## 5. Strategi Transaksi Atomik & Audit Trail via PostgreSQL RPC

Menggunakan `supabase.rpc(...)` mengeksekusi seluruh rangkaian operasi dalam **1 transaksi PostgreSQL tunggal**. Setiap RPC yang menerima `p_user_id UUID` wajib memulai blok dengan:

```sql
PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);
```

Dengan cara ini, seluruh trigger `audit_logs` dan `fn_record_box_movement()` otomatis terisi `user_id` / `moved_by` tanpa perlu panggilan `logAudit()` duplikat dari layer service Express (`logAudit()` hanya dipakai oleh `POST /api/v1/auth/login-audit`).

**Daftar RPC Resmi v1.0:**
1. `fn_next_document_number(p_doc_type, p_counter_id, p_counter_code)`
2. `fn_approve_order(p_order_id, p_user_id, p_notes, p_film_adjustments JSONB, p_inventory_adjustments JSONB)` — adjust qty (opsional), lock order, transisi `PENDING → APPROVED` (stok Warehouse belum dipotong di tahap ini).
3. `fn_update_order_inventory_items(p_order_id, p_user_id, p_inventory_items JSONB)` — ganti/tambah/hapus `order_inventory_details` secara atomik saat `PENDING | APPROVED | PROCESSING` (cegah duplikat item & cek item aktif; pertahankan `requested_quantity` saat `APPROVED`/`PROCESSING`).
4. `fn_reject_order(p_order_id, p_user_id, p_reason)`
5. `fn_process_order(p_order_id, p_user_id)`
6. `fn_verify_order_packing(p_order_id, p_user_id)` — cek 100% film packed, potong stok `WAREHOUSE` (`ORDER_OUT`, `FOR UPDATE`, ordered by `inventory_item_id`) secara atomik, & status → `READY_TO_SHIP`.
6. `fn_assign_box_to_order(p_order_id, p_box_id, p_user_id)`
7. `fn_unassign_box_from_order(p_order_id, p_box_usage_id, p_user_id)`
8. `fn_start_delivery_trip(p_trip_id, p_user_id)` — cek maks 1 trip `ONGOING` per Driver & Armada, cek tiap stop punya minimal 1 order, trip → `ONGOING`, order → `DELIVERY`.
9. `fn_unassign_order_from_stop(p_stop_id, p_order_id, p_user_id)` — saat trip `PLANNED`, lepas order & kembalikan status → `READY_TO_SHIP`.
10. `fn_create_receiving(p_order_id, p_user_id, p_notes, p_film_details JSONB, p_attachments JSONB)` — simpan receiving, auto-hitung `DELIVERED`/`PARTIAL_DELIVERED`, validasi foto wajib jika `PARTIAL_DELIVERED`, tambah stok `PDC` tujuan, pindahkan box kiriman ke `AT_PDC` dengan `trip_id` & `moved_by`.
11. `fn_register_box_returns_batch(p_counter_id, p_box_ids UUID[], p_user_id)`
12. `fn_cancel_box_return(p_return_id, p_user_id)`
13. `fn_pickup_box_returns_batch(p_stop_id, p_return_ids UUID[], p_user_id)`
14. `fn_verify_box_return(p_return_id, p_user_id)`
15. `fn_admin_update_box_status(p_box_id, p_new_status, p_new_counter_id, p_notes, p_user_id)`
16. `fn_create_material_return(p_counter_id, p_user_id, p_notes, p_details JSONB, p_box_ids UUID[], p_attachments JSONB)`
17. `fn_pickup_material_returns_batch(p_stop_id, p_return_ids UUID[], p_user_id)`
18. `fn_confirm_material_return_received(p_return_id, p_user_id)`
19. `fn_resolve_material_return(p_return_id, p_user_id, p_decisions JSONB)` — bila `WILL_REPLACE`, auto-create Replacement Order berstatus `APPROVED` & potong stok bila perlu.
20. `fn_create_inventory_complaint(p_order_id, p_detail_id, p_user_id, p_qty, p_reason, p_notes, p_attachments JSONB)`
21. `fn_resolve_inventory_complaint(p_complaint_id, p_user_id, p_status, p_notes)` — bila `WILL_REPLACE`, auto-create Replacement Order berstatus `APPROVED` (stok Warehouse dipotong sekali saat diverifikasi `READY_TO_SHIP`).
22. `fn_adjust_counter_stock(p_counter_id, p_item_id, p_movement_type, p_quantity, p_user_id, p_notes)` — menangani `RESTOCK_IN`, `USAGE_OUT`, `ADJUSTMENT`.

---

## 6. Arsitektur Storage & Attachments

- **Bucket `inventory-images`:** Gambar katalog `inventory_items` (`image/jpeg`, `image/png`, `image/webp`, max `5 MB`, rate limit 30 req/15 menit/IP).
- **Bucket `package-images`:** Gambar model mobil/paket kaca film pada `vehicles.img_url` (`image/jpeg`, `image/png`, `image/webp`, max `5 MB`, khusus `SUPER_ADMIN`, otomatis menghapus file lama di Storage saat diganti/dihapus).
- **Bucket `wms-attachments`:** Bukti foto kendala untuk `order_receivings`, `material_returns`, dan `inventory_complaints` (`image/jpeg`, `image/png`, `image/webp`, max `5 MB` — **PDF dilarang**).
- **Pola 2-Tahap Upload-Then-Verify:**
  1. `POST /api/v1/attachments/upload-url` menghasilkan signed URL dengan path deterministik `<module_name>/<uuid>.<ext>`.
  2. Klien mengunggah binary langsung ke Supabase Storage.
  3. Untuk record wajib foto (`PARTIAL_DELIVERED` receiving, `material_returns`, `inventory_complaints`), path dikirim dalam payload transaksi; backend memverifikasi keberadaan objek & ukuran di Storage sebelum memanggil RPC penyimpanan.
  4. Untuk lampiran tambahan setelah record ada, gunakan `POST /api/v1/attachments/confirm`.
  5. `DELETE /api/v1/attachments/:id` menolak penghapusan jika record terkait mewajibkan foto dan hanya tersisa 1 attachment.

---

## 7. Arsitektur Push Notification (FCM)

- `src/modules/notifications/notifications.service.ts` menyediakan helper:
  - `sendNotification(userId, title, body, data)`
  - `sendNotificationToUsers(userIds, title, body, data)`
  - `sendNotificationToRole(roleCode, title, body, data, options?: { counterId?: string; counterType?: 'WAREHOUSE' | 'PDC' })`
- Pengiriman selalu dibungkus `try/catch` **non-blocking** agar kegagalan jaringan Firebase tidak pernah membatalkan transaksi bisnis yang sudah commit di PostgreSQL.
- Token gagal (`messaging/invalid-registration-token`, `messaging/registration-token-not-registered`) otomatis di-set `is_active = false`.

---

## 8. Error Handling, Response Envelope, & Deployment

- **Middleware Global (`src/index.ts`):**
  - CORS middleware
  - `express.json()`
  - Seluruh route modul di `/api/v1/*` + `GET /health`
  - Header `X-API-Version: 1.0` & `X-Request-Id`
  - 404 Not Found handler untuk route yang tidak dikenal
  - Global error handler yang memetakan `AppError`, `ZodError` (`error.issues`), dan error tak terduga ke format JSON konsisten.
- **Response Format:**
  - Sukses: `{ message: string, data?: unknown, pagination?: { total, page, limit, total_pages } }`
  - Error: `{ error: string, details?: unknown }`
