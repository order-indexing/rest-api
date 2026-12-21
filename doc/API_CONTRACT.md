# API Contract — Ordinex WMS Backend (v1.0)

- **Base URL:** `/api/v1` (plus `GET /health`)
- **API Version Header:** `X-API-Version: 1.0`
- **Autentikasi:** `Authorization: Bearer <supabase_access_token>` (wajib di semua endpoint kecuali `GET /health` dan `POST /api/v1/auth/register`)
- **Format Sukses:** `{ "message": "...", "data": ..., "pagination"?: { "total": 0, "page": 1, "limit": 20, "total_pages": 0 } }`
- **Format Error:** `{ "error": "...", "details"?: ZodIssue[] }`
- **HTTP Status Codes:** `200 OK`, `201 Created`, `400 Bad Request` (validasi Zod `issues` / input), `401 Unauthorized`, `403 Forbidden` (role/scoping/user belum aktif), `404 Not Found`, `409 Conflict` (duplikat / trip bentrok / double backorder), `422 Unprocessable Entity` (pelanggaran state machine / stok kurang / foto wajib belum ada), `429 Too Many Requests`, `500 Internal Server Error`.

---

## 1. Health

| Method | Path | Role | Deskripsi |
|---|---|---|---|
| `GET` | `/health` | Public | Cek status server (`{ ok: true, env, version: '1.0', uptime, timestamp }`). |

---

## 2. Auth (`/api/v1/auth`)

| Method | Path | Role | Deskripsi & Payload/Aturan |
|---|---|---|---|
| `POST` | `/api/v1/auth/register` | Bearer Token *(user baru di Supabase Auth)* | Sinkronisasi profil ke `public.users` dengan `role_id = NULL`, `is_active = false`. Body: `{ username, full_name, phone_number?, avatar_url? }`. Memicu FCM ke `SUPER_ADMIN`. |
| `POST` | `/api/v1/auth/login-audit` | Semua Role Aktif | Mencatat action `LOGIN` ke `audit_logs` (beserta IP address). |

---

## 3. Users (`/api/v1/users`)

| Method | Path | Role | Deskripsi & Payload/Aturan |
|---|---|---|---|
| `GET` | `/api/v1/users/me` | Semua Role Aktif | **Endpoint kanonis profil user** (termasuk `role` & `counters`). |
| `PATCH` | `/api/v1/users/me` | Semua Role Aktif | Update profil sendiri (`username`, `phone_number`, `full_name`, `avatar_url`). |
| `PATCH` | `/api/v1/users/me/counters/:counterId/primary` | Semua Role Aktif | Mengubah primary counter milik sendiri. |
| `GET` | `/api/v1/users` | `SUPER_ADMIN` | List user dengan filter `?role_code=&is_active=&pending_approval=&counter_id=&search=&page=&limit=`. |
| `GET` | `/api/v1/users/:id` | `SUPER_ADMIN` | Detail user beserta role & counter assignments. |
| `PATCH` | `/api/v1/users/:id/approve` | `SUPER_ADMIN` | Menyetujui & mengaktifkan user baru. Body: `{ role_id, counter_ids?: string[] }`. Memicu FCM ke user tsb. |
| `PATCH` | `/api/v1/users/:id/role` | `SUPER_ADMIN` | Mengubah `role_id` user (tervalidasi kompatibilitas `user_counters` di DB). |
| `PATCH` | `/api/v1/users/:id/status` | `SUPER_ADMIN` | Aktivasi/deaktivasi user (`{ is_active: boolean }`). |
| `DELETE` | `/api/v1/users/:id` | `SUPER_ADMIN` | Soft delete user (`deleted_at`, `is_active = false`). |
| `POST` | `/api/v1/users/:id/counters` | `SUPER_ADMIN` | Assign counter ke user (`{ counter_id }`). Trigger DB memvalidasi kecocokan role vs tipe counter (dan mencegah `CHECKER` campuran Warehouse+PDC). |
| `DELETE` | `/api/v1/users/:id/counters/:counterId` | `SUPER_ADMIN` | Unassign counter dari user. |
| `PATCH` | `/api/v1/users/:id/counters/:counterId/primary` | `SUPER_ADMIN` | Set primary counter user. |

---

## 4. Roles (`/api/v1/roles`)

| Method | Path | Role | Deskripsi |
|---|---|---|---|
| `GET` | `/api/v1/roles` | `SUPER_ADMIN` | Daftar 6 master role aktif (`SUPER_ADMIN`, `SUPERVISOR`, `PDC_STAFF`, `WAREHOUSE_STAFF`, `DRIVER`, `CHECKER`). |

---

## 5. Delivery Locations (`/api/v1/delivery-locations`)

| Method | Path | Role | Deskripsi |
|---|---|---|---|
| `GET` | `/api/v1/delivery-locations` | `SUPER_ADMIN`, `SUPERVISOR`, `WAREHOUSE_STAFF`, `DRIVER` | List semua lokasi aktif (`PDC_STAFF` & seluruh `CHECKER` ditolak `403`). |
| `GET` | `/api/v1/delivery-locations/:id` | `SUPER_ADMIN`, `SUPERVISOR`, `WAREHOUSE_STAFF`, `DRIVER` | Detail lokasi (`PDC_STAFF` & seluruh `CHECKER` ditolak `403`). |
| `POST` | `/api/v1/delivery-locations` | `SUPER_ADMIN` | Buat lokasi (`name`, `address?`, `latitude?`, `longitude?`, `phone_number?`, `is_active?`). |
| `PATCH` | `/api/v1/delivery-locations/:id` | `SUPER_ADMIN` | Update lokasi. |
| `DELETE` | `/api/v1/delivery-locations/:id` | `SUPER_ADMIN` | Soft delete lokasi (diblokir `422` jika masih ada Order aktif, Box, atau Return aktif pada counter di lokasi tsb). |

---

## 6. Counters (`/api/v1/counters`)

| Method | Path | Role | Deskripsi |
|---|---|---|---|
| `GET` | `/api/v1/counters` | `SUPER_ADMIN`, `SUPERVISOR`, `WAREHOUSE_STAFF`, `DRIVER`, `CHECKER` *(khusus `WAREHOUSE`)* | List semua counter aktif beserta relasi `location`. `PDC_STAFF` & `CHECKER @ PDC` ditolak `403`; khusus `CHECKER @ WAREHOUSE`, field `location` & `location_id` disaring/disembunyikan. |
| `GET` | `/api/v1/counters/:id` | `SUPER_ADMIN`, `SUPERVISOR`, `WAREHOUSE_STAFF`, `DRIVER`, `CHECKER` *(khusus `WAREHOUSE`)* | Detail counter (aturan akses & field hiding sama seperti list). |
| `POST` | `/api/v1/counters` | `SUPER_ADMIN` | Buat counter (`type: WAREHOUSE \| PDC`, `code`, `name`, `location_id`, `is_active?`). Maks 1 `WAREHOUSE` aktif. |
| `PATCH` | `/api/v1/counters/:id` | `SUPER_ADMIN` | Update counter. |
| `DELETE` | `/api/v1/counters/:id` | `SUPER_ADMIN` | Soft delete counter (diblokir `422` jika masih ada Order aktif, Box, atau Return aktif). |

---

## 7. Vehicles (`/api/v1/vehicles`)

| Method | Path | Role | Deskripsi |
|---|---|---|---|
| `GET` | `/api/v1/vehicles` | `SUPER_ADMIN`, `SUPERVISOR`, `WAREHOUSE_STAFF` | List model mobil customer (`?is_active=&search=`), termasuk `img_url`. |
| `GET` | `/api/v1/vehicles/:id` | `SUPER_ADMIN`, `SUPERVISOR`, `WAREHOUSE_STAFF` | Detail model mobil (`img_url`). |
| `POST` | `/api/v1/vehicles` | `SUPER_ADMIN` | Buat model mobil (`code`, `name`, `img_url?`, `is_active?`). |
| `PATCH` | `/api/v1/vehicles/:id` | `SUPER_ADMIN` | Update model mobil (jika `img_url` diganti atau di-set `null`, file lama di bucket `package-images` otomatis dihapus). |
| `DELETE` | `/api/v1/vehicles/:id` | `SUPER_ADMIN` | Soft delete model mobil. |
| `POST` | `/api/v1/vehicles/images/upload-url` | `SUPER_ADMIN` | Generate signed upload URL ke bucket `package-images` (`{ vehicleId, fileName?, contentType: 'image/jpeg' \| 'image/png' \| 'image/webp', fileSize <= 5242880 }`, rate limited). |
| `POST` | `/api/v1/vehicles/images/confirm` | `SUPER_ADMIN` | Verifikasi upload gambar di Storage, simpan `vehicles.img_url`, dan hapus otomatis file gambar lama di bucket `package-images`. |

---

## 8. Film Products (`/api/v1/film-products`)

| Method | Path | Role | Deskripsi |
|---|---|---|---|
| `GET` | `/api/v1/film-products` | `SUPER_ADMIN`, `SUPERVISOR`, `WAREHOUSE_STAFF`, `CHECKER` *(khusus `WAREHOUSE`)* | List produk kaca film (`?brand=&is_active=&search=`). `CHECKER @ PDC`, `PDC_STAFF`, & `DRIVER` ditolak `403`. |
| `GET` | `/api/v1/film-products/:id` | `SUPER_ADMIN`, `SUPERVISOR`, `WAREHOUSE_STAFF`, `CHECKER` *(khusus `WAREHOUSE`)* | Detail produk kaca film (`CHECKER @ PDC`, `PDC_STAFF`, & `DRIVER` ditolak `403`). |
| `POST` | `/api/v1/film-products` | `SUPER_ADMIN` | Buat produk film (`brand`, `type_code`, `name?`, `is_active?`). |
| `PATCH` | `/api/v1/film-products/:id` | `SUPER_ADMIN` | Update produk film. |
| `DELETE` | `/api/v1/film-products/:id` | `SUPER_ADMIN` | Soft delete produk film. |

---

## 9. Packages & Package Positions (`/api/v1/packages`)

| Method | Path | Role | Deskripsi |
|---|---|---|---|
| `GET` | `/api/v1/packages` | `SUPER_ADMIN`, `SUPERVISOR`, `WAREHOUSE_STAFF`, `PDC_STAFF` *(scoped)*, `CHECKER` *(PDC scoped)* | List paket beserta relasi `vehicle` (termasuk `vehicle.img_url`) dan posisi aktif (`deleted_at IS NULL`). `PDC_STAFF` & `CHECKER @ PDC` ter-filter ke counter miliknya; `CHECKER @ WAREHOUSE` & `DRIVER` ditolak `403`. |
| `GET` | `/api/v1/packages/:id` | `SUPER_ADMIN`, `SUPERVISOR`, `WAREHOUSE_STAFF`, `PDC_STAFF` *(scoped)*, `CHECKER` *(PDC scoped)* | Detail paket beserta posisi aktif (`PDC_STAFF` & `CHECKER @ PDC` diblokir `403` jika bukan counter-nya). |
| `POST` | `/api/v1/packages` | `SUPER_ADMIN` | Buat paket (`counter_id`, `vehicle_id`, `name`, `is_active?`, `positions?[]`). |
| `PATCH` | `/api/v1/packages/:id` | `SUPER_ADMIN` | Update header paket. |
| `DELETE` | `/api/v1/packages/:id` | `SUPER_ADMIN` | Soft delete paket & cascade soft delete `package_positions`. |
| `GET` | `/api/v1/packages/:packageId/positions` | `SUPER_ADMIN`, `SUPERVISOR`, `WAREHOUSE_STAFF`, `PDC_STAFF` *(scoped)*, `CHECKER` *(PDC scoped)* | List posisi paket aktif. |
| `POST` | `/api/v1/packages/:packageId/positions` | `SUPER_ADMIN` | Tambah posisi paket. |
| `PATCH` | `/api/v1/packages/:packageId/positions/:positionId` | `SUPER_ADMIN` | Update posisi paket. |
| `DELETE` | `/api/v1/packages/:packageId/positions/:positionId` | `SUPER_ADMIN` | Soft delete posisi paket. |

---

## 10. Inventory Items & Multi-Counter Stock (`/api/v1/inventory-items`)

| Method | Path | Role | Deskripsi |
|---|---|---|---|
| `GET` | `/api/v1/inventory-items` | `SUPER_ADMIN`, `SUPERVISOR`, `WAREHOUSE_STAFF`, `PDC_STAFF`, `CHECKER` | List master item inventory (`?is_active=&search=`). (`DRIVER` ditolak `403`). |
| `GET` | `/api/v1/inventory-items/stocks` | `SUPER_ADMIN`, `SUPERVISOR`, `WAREHOUSE_STAFF`, `PDC_STAFF` *(scoped)*, `CHECKER` *(PDC scoped)* | List saldo stok per counter (`?counter_id=&inventory_item_id=`). |
| `GET` | `/api/v1/inventory-items/:id` | `SUPER_ADMIN`, `SUPERVISOR`, `WAREHOUSE_STAFF`, `PDC_STAFF` *(scoped)*, `CHECKER` *(PDC scoped)* | Detail master item inventory beserta saldo stok per counter sesuai akses. |
| `POST` | `/api/v1/inventory-items` | `SUPER_ADMIN` | Buat master item inventory (`name`, `unit`, `img_url?`, `is_active?`). |
| `PATCH` | `/api/v1/inventory-items/:id` | `SUPER_ADMIN` | Update master item inventory. |
| `DELETE` | `/api/v1/inventory-items/:id` | `SUPER_ADMIN` | Soft delete master item inventory. |
| `POST` | `/api/v1/inventory-items/images/upload-url` | `SUPER_ADMIN` | Generate signed upload URL ke bucket `inventory-images` (rate limited). |
| `POST` | `/api/v1/inventory-items/images/confirm` | `SUPER_ADMIN` | Verifikasi upload gambar di Storage & simpan `img_url`. |
| `POST` | `/api/v1/inventory-items/:id/restock` | `WAREHOUSE_STAFF`, `SUPER_ADMIN` | Tambah stok `RESTOCK_IN` khusus di counter `WAREHOUSE`. Body: `{ quantity > 0, notes? }`. |
| `POST` | `/api/v1/inventory-items/:id/usage` | `PDC_STAFF`, `SUPER_ADMIN` | Catat pemakaian stok `USAGE_OUT` di counter `PDC` milik user. Body: `{ counter_id, quantity > 0, notes? }`. |
| `POST` | `/api/v1/inventory-items/:id/adjustments` | `WAREHOUSE_STAFF`, `SUPER_ADMIN` | Penyesuaian stok `ADJUSTMENT` (`{ counter_id, quantity_delta != 0, notes }`). |
| `GET` | `/api/v1/inventory-items/:id/movements` | `SUPER_ADMIN`, `SUPERVISOR`, `WAREHOUSE_STAFF`, `PDC_STAFF` *(scoped)* | Riwayat mutasi stok item (`?counter_id=&movement_type=&from_date=&to_date=&page=&limit=`). `CHECKER` & `DRIVER` ditolak `403`. |

---

## 11. Fleet Vehicles (`/api/v1/fleet-vehicles`)

| Method | Path | Role | Deskripsi |
|---|---|---|---|
| `GET` | `/api/v1/fleet-vehicles` | `SUPER_ADMIN`, `SUPERVISOR`, `WAREHOUSE_STAFF`, `DRIVER` | List armada (`?is_active=&search=`). (`PDC_STAFF` & `CHECKER` ditolak `403`). |
| `GET` | `/api/v1/fleet-vehicles/:id` | `SUPER_ADMIN`, `SUPERVISOR`, `WAREHOUSE_STAFF`, `DRIVER`, `PDC_STAFF` *(scoped)*, `CHECKER` *(PDC scoped)* | Detail armada. `PDC_STAFF` & `CHECKER @ PDC` hanya boleh mengakses armada yang memiliki minimal 1 `delivery_trips` aktif (`deleted_at IS NULL`) mengunjungi lokasi PDC-nya (`403` jika tidak; `CHECKER @ WAREHOUSE` ditolak `403`). |
| `POST` | `/api/v1/fleet-vehicles` | `SUPER_ADMIN` | Buat armada (`plate_number`, `vehicle_type`, `capacity_description?`, `is_active?`). |
| `PATCH` | `/api/v1/fleet-vehicles/:id` | `SUPER_ADMIN` | Update armada (menonaktifkan armada terikat trip `PLANNED`/`ONGOING` ditolak `422`). |
| `DELETE` | `/api/v1/fleet-vehicles/:id` | `SUPER_ADMIN` | Soft delete armada (diblokir `422` jika terikat trip `PLANNED`/`ONGOING`). |

---

## 12. Container Boxes, Returns, & 360° Tracking (`/api/v1/boxes`)

| Method | Path | Role | Deskripsi |
|---|---|---|---|
| `GET` | `/api/v1/boxes` | Semua Role Aktif *(scoped)* | List box dengan pagination (`?status=&counter_id=&search=&page=&limit=`). `PDC_STAFF` & `CHECKER @ PDC` ter-scope ke `current_counter_id`; `DRIVER` ter-scope ke box pada trip `PLANNED`/`ONGOING` miliknya serta box retur/retur material siap jemput pada stop tripnya. |
| `GET` | `/api/v1/boxes/pdc-returnable` | `PDC_STAFF`, `SUPER_ADMIN` | Box `AT_PDC` di `counter_id` yang siap retur (tidak sedang `PENDING` di `order_box_returns` atau `material_returns`). |
| `POST` | `/api/v1/boxes/returns` | `PDC_STAFF`, `SUPER_ADMIN` | **Batch register** box kosong untuk retur (`{ counter_id, container_box_ids: string[] }`). **Tanpa `order_id`**. |
| `GET` | `/api/v1/boxes/returns` | Semua Role Aktif *(scoped)* | List antrean Box Return (`?counter_id=&status=PENDING\|RETURNED\|CANCELLED&container_box_id=&page=&limit=`). `PDC_STAFF` & `CHECKER @ PDC` ter-scope ke counter miliknya; `DRIVER` ter-scope ke counter PDC di lokasi stop trip `PLANNED`/`ONGOING` miliknya. |
| `PATCH` | `/api/v1/boxes/returns/:returnId/cancel` | `PDC_STAFF`, `SUPER_ADMIN` | Batalkan pendaftaran retur selama `status = PENDING` & belum di-pickup (`status -> CANCELLED`). |
| `PATCH` | `/api/v1/boxes/returns/:returnId/verify` | `WAREHOUSE_STAFF`, `SUPER_ADMIN` | Verifikasi kedatangan box retur di Warehouse via RPC `fn_verify_box_return` (`status -> RETURNED`, box → `AVAILABLE` @ Warehouse). |
| `GET` | `/api/v1/boxes/history` | `SUPER_ADMIN`, `SUPERVISOR`, `WAREHOUSE_STAFF`, `CHECKER` *(khusus `WAREHOUSE`)* | Histori pergerakan box global via `v_box_history` dengan filter & pagination (`CHECKER @ PDC`, `PDC_STAFF`, & `DRIVER` ditolak `403`). |
| `GET` | `/api/v1/boxes/usage-history` | `SUPER_ADMIN`, `SUPERVISOR`, `WAREHOUSE_STAFF`, `CHECKER` *(khusus `WAREHOUSE`)* | Histori pemakaian box arah kirim via `v_box_usage_history` dengan filter & pagination (`CHECKER @ PDC`, `PDC_STAFF`, & `DRIVER` ditolak `403`). |
| `GET` | `/api/v1/boxes/:id/tracking` | `SUPER_ADMIN`, `SUPERVISOR`, `WAREHOUSE_STAFF`, `PDC_STAFF` *(scoped)*, `CHECKER` *(WH: global, PDC: scoped)* | **360° Box Tracking:** status & lokasi terkini + timeline movement lengkap (`DRIVER` ditolak `403`; `PDC_STAFF` & `CHECKER @ PDC` hanya box di/terkait order/retur counter-nya). |
| `GET` | `/api/v1/boxes/:id/history` | Sama seperti `/:id/tracking` | Histori pergerakan 1 box via `v_box_history` (paginated). |
| `GET` | `/api/v1/boxes/:id/usage-history` | Sama seperti `/:id/tracking` | Histori pemakaian 1 box via `v_box_usage_history` (paginated). |
| `GET` | `/api/v1/boxes/:id/usages/:orderId/contents` | Sama seperti `/:id/tracking` | Rincian isi film dalam box untuk order tertentu (`PDC_STAFF` & `CHECKER @ PDC` juga wajib punya akses ke counter `orderId`). |
| `GET` | `/api/v1/boxes/:id` | Semua Role Aktif *(scoped)* | Detail box (`PDC_STAFF`, `CHECKER @ PDC`, & `DRIVER` mengikuti scoping `GET /api/v1/boxes`). |
| `POST` | `/api/v1/boxes` | `SUPER_ADMIN` | Buat master box (`box_code`, `status?`, `current_counter_id?`). |
| `PATCH` | `/api/v1/boxes/:id` | `WAREHOUSE_STAFF`, `SUPER_ADMIN` | Update box; perubahan `status` / `current_counter_id` **wajib** melalui RPC `fn_admin_update_box_status`. (`box_code` hanya boleh diubah `SUPER_ADMIN`). |
| `DELETE` | `/api/v1/boxes/:id` | `SUPER_ADMIN` | Soft delete box (diblokir `400` jika `status = TRANSIT`). |

---

## 13. Orders, Packing, & Receiving Detail (`/api/v1/orders`)

| Method | Path | Role | Deskripsi |
|---|---|---|---|
| `GET` | `/api/v1/orders` | Semua Role Aktif *(scoped)* | List order dengan filter (`?status=&counter_id=&order_type=&from_date=&to_date=&search=&page=&limit=`). `PDC_STAFF` & `CHECKER @ PDC` ter-scope ke counter miliknya; `DRIVER` ter-scope ke order yang ada pada trip miliknya. |
| `POST` | `/api/v1/orders` | `PDC_STAFF`, `SUPER_ADMIN` | Buat Order `REGULAR` (`counter_id`, wajib `film_requests.length >= 1`, opsional `inventory_items`, `notes`). **Tanpa `box_return_ids`**. |
| `GET` | `/api/v1/orders/:id` | Semua Role Aktif *(scoped)* | Detail lengkap order (`PDC_STAFF` & `CHECKER @ PDC` ter-scope counter; `DRIVER` ter-scope trip). |
| `PATCH` | `/api/v1/orders/:id` | `PDC_STAFF` *(scoped)*, `WAREHOUSE_STAFF`, `SUPERVISOR`, `SUPER_ADMIN` | Saat `PENDING`: hanya `PDC_STAFF`/`SUPER_ADMIN` (boleh edit `notes`, `film_requests`, `inventory_items`). Saat `APPROVED`/`PROCESSING`: seluruh role di atas boleh memperbarui **`inventory_items` saja** via RPC `fn_update_order_inventory_items` (menolak `film_requests`/`notes` `400`, menolak duplikat `inventory_item_id` `400`, mengirim FCM `ORDER_INVENTORY_UPDATED` ke `WAREHOUSE_STAFF` & `SUPERVISOR`). Terkunci permanen saat `READY_TO_SHIP` ke atas. **Tanpa `box_return_ids`**. |
| `DELETE` | `/api/v1/orders/:id` | `PDC_STAFF`, `SUPER_ADMIN` | Soft delete Order `PENDING` (`PDC_STAFF` ter-scope ke counter miliknya). |
| `PATCH` | `/api/v1/orders/:id/approve` | `SUPERVISOR`, `SUPER_ADMIN` | Approve Order `PENDING` via RPC `fn_approve_order`. Mendukung penyesuaian qty sebelum diproses: `{ notes?, film_adjustments?: [{ order_film_detail_id, total_quantity, adjustment_notes }], inventory_adjustments?: [{ order_inventory_detail_id, quantity, adjustment_notes }] }`. *(Pemotongan stok inventory `WAREHOUSE` dipindah ke `verify-packing` saat `READY_TO_SHIP`.)* |
| `PATCH` | `/api/v1/orders/:id/reject` | `SUPERVISOR`, `SUPER_ADMIN` | Reject Order `PENDING` via RPC `fn_reject_order` (`{ reject_reason }`, min 3 karakter). |
| `PATCH` | `/api/v1/orders/:id/process` | `WAREHOUSE_STAFF`, `SUPER_ADMIN` | Mulai packing (`APPROVED -> PROCESSING`) via RPC `fn_process_order`. |
| `POST` | `/api/v1/orders/:id/boxes` | `WAREHOUSE_STAFF`, `SUPER_ADMIN` | Alokasikan Container Box `AVAILABLE` ke order `PROCESSING` (`{ container_box_id }`). |
| `DELETE` | `/api/v1/orders/:id/boxes/:boxUsageId` | `WAREHOUSE_STAFF`, `SUPER_ADMIN` | Lepas box dari order `PROCESSING` via RPC `fn_unassign_box_from_order` (box → `AVAILABLE` @ Warehouse). |
| `PUT` | `/api/v1/orders/:id/boxes/:boxUsageId/contents` | `WAREHOUSE_STAFF`, `SUPER_ADMIN` | Isi/update rincian film ke box pada order `:id` (`{ items: [{ order_film_detail_id, quantity }] }`, memvalidasi `boxUsage.order_id === :id`, total ≤ `total_quantity`). |
| `GET` | `/api/v1/orders/:id/packing-summary` | `WAREHOUSE_STAFF`, `CHECKER` *(WH)*, `SUPERVISOR`, `SUPER_ADMIN` | Ringkasan progress packing per item film & status `is_fully_packed`. |
| `PATCH` | `/api/v1/orders/:id/verify-packing` | `CHECKER` *(wajib counter `WAREHOUSE`)*, `SUPER_ADMIN` | Verifikasi fisik hasil packing 100% lengkap (`PROCESSING -> READY_TO_SHIP`) via RPC `fn_verify_order_packing`, sekaligus memotong stok inventory `WAREHOUSE` (`ORDER_OUT`) secara atomik & mengunci permanen `order_inventory_details`. |
| `GET` | `/api/v1/orders/:id/fulfillment` | `PDC_STAFF` *(scoped)*, `CHECKER` *(scoped)*, `SUPERVISOR`, `WAREHOUSE_STAFF`, `SUPER_ADMIN` | Rekap pemenuhan per item via `v_order_item_fulfillment`. |
| `GET` | `/api/v1/orders/:id/box-contents` | Semua Role Aktif *(scoped)* | Daftar isi box per order via `v_box_usage_history` (`PDC_STAFF`/`CHECKER @ PDC` ter-scope counter; `DRIVER` ter-scope trip). |
| `GET` | `/api/v1/orders/:id/receiving` | Semua Role Aktif *(scoped)* | Detail konfirmasi receiving order `:id` beserta `attachments` (`PDC_STAFF`/`CHECKER @ PDC` ter-scope counter; `DRIVER` ter-scope trip). |
| `POST` | `/api/v1/orders/:id/backorder` | `PDC_STAFF` *(scoped)*, `SUPER_ADMIN` | Tombol manual membuat `BACKORDER` (`PENDING`) dari order `PARTIAL_DELIVERED` (maks 1x per order asal). |

---

## 14. Deliveries & Trips (`/api/v1/deliveries`)

| Method | Path | Role | Deskripsi |
|---|---|---|---|
| `GET` | `/api/v1/deliveries/drivers` | `WAREHOUSE_STAFF`, `SUPERVISOR`, `SUPER_ADMIN` | Daftar akun `DRIVER` aktif (`is_active = true`, `deleted_at IS NULL`) untuk dropdown penjadwalan trip. |
| `POST` | `/api/v1/deliveries/trips` | `WAREHOUSE_STAFF`, `SUPER_ADMIN` | Buat Delivery Trip (`PLANNED`) beserta `stops` (`driver_id`, `fleet_vehicle_id`, `trip_date`, `estimated_departure?`, `stops[]`). |
| `GET` | `/api/v1/deliveries/trips` | Semua Role Aktif *(scoped)* | List trips (`?trip_date=&driver_id=&status=&page=&limit=`). `DRIVER` hanya melihat trip miliknya; `PDC_STAFF` & `CHECKER @ PDC` ter-filter ke trip yang mengunjungi lokasi PDC-nya. |
| `GET` | `/api/v1/deliveries/trips/:id` | Semua Role Aktif *(scoped)* | Detail trip (`DRIVER` diblokir `403` jika bukan trip-nya; `PDC_STAFF` & `CHECKER @ PDC` ter-scope lokasi & array order/pickup/return di dalam stop difilter ke counter-nya). |
| `PATCH` | `/api/v1/deliveries/trips/:id/start` | `DRIVER` *(trip miliknya)*, `SUPER_ADMIN` | Start trip via RPC `fn_start_delivery_trip` (`PLANNED -> ONGOING`, seluruh `trip_stops` serentak `PENDING -> ONGOING` & mengisi `started_at`, orders → `DELIVERY`). Cek maks 1 `ONGOING` per Driver & Armada dan tiap stop punya ≥ 1 order. |
| `PATCH` | `/api/v1/deliveries/trips/:id/cancel` | `WAREHOUSE_STAFF`, `SUPER_ADMIN` | Cancel trip `PLANNED`: ubah seluruh `trip_stops` ke `CANCELLED` (`cancelled_at`), lepas semua order (kembali `READY_TO_SHIP`), box pickups, & material returns. |
| `POST` | `/api/v1/deliveries/stops/:stopId/orders` | `WAREHOUSE_STAFF`, `SUPER_ADMIN` | Assign order berstatus `READY_TO_SHIP` ke stop pada trip `PLANNED` (`order -> SCHEDULED`). |
| `DELETE` | `/api/v1/deliveries/stops/:stopId/orders/:orderId` | `WAREHOUSE_STAFF`, `SUPER_ADMIN` | Unassign 1 order dari stop saat trip `PLANNED` via RPC `fn_unassign_order_from_stop` (`order -> READY_TO_SHIP`). |
| `PATCH` | `/api/v1/deliveries/stops/:stopId/arrive` | `DRIVER` *(trip miliknya)*, `SUPER_ADMIN` | Tandai stop `ONGOING -> ARRIVED` (urutan `sequence_number` ketat: stop sebelumnya harus `COMPLETED`; ditolak jika stop `PENDING` atau `CANCELLED`). Mengirim FCM `DRIVER_ARRIVED` (non-blocking, deduplikasi per `user_id`) ke seluruh `PDC_STAFF` & `CHECKER` aktif pada counter PDC aktif di `stop.location_id`. |
| `PATCH` | `/api/v1/deliveries/stops/:stopId/complete` | `DRIVER` *(trip miliknya)*, `SUPER_ADMIN` | Tandai stop `COMPLETED` (wajib semua order di stop sudah `DELIVERED`/`PARTIAL_DELIVERED`). Stop terakhir otomatis mengubah trip → `COMPLETED`. |
| `GET` | `/api/v1/deliveries/stops/:stopId/pending-box-returns` | Semua Role Aktif *(scoped)* | Daftar `order_box_returns` `PENDING` di lokasi PDC stop tsb (`DRIVER` wajib pemilik trip; `PDC_STAFF` & `CHECKER @ PDC` ter-scope lokasi & counter). |
| `POST` | `/api/v1/deliveries/stops/:stopId/box-pickups` | `DRIVER` *(trip miliknya)*, `SUPER_ADMIN` | **Endpoint kanonis pickup 1-langkah (batch):** `{ order_box_return_ids: string[] }`. Mengubah box `AT_PDC -> TRANSIT`. |
| `GET` | `/api/v1/deliveries/trips/:id/box-pickups` | Semua Role Aktif *(scoped)* | Daftar box pickups dalam 1 trip (`DRIVER` wajib pemilik trip; `PDC_STAFF` & `CHECKER @ PDC` ter-scope lokasi & counter). |
| `GET` | `/api/v1/deliveries/stops/:stopId/pending-material-returns` | Semua Role Aktif *(scoped)* | Daftar `material_returns` `PENDING` di lokasi PDC stop tsb (`DRIVER` wajib pemilik trip; `PDC_STAFF` & `CHECKER @ PDC` ter-scope lokasi & counter). |
| `POST` | `/api/v1/deliveries/stops/:stopId/material-returns` | `DRIVER` *(trip miliknya)*, `WAREHOUSE_STAFF`, `SUPER_ADMIN` | Tempel/angkut `material_returns` (`{ material_return_ids: string[] }`) ke stop. Status retur → `IN_TRANSIT`, box terkait → `TRANSIT`. |

---

## 15. Receivings (`/api/v1/receivings`)

> **Catatan:** Pembacaan detail receiving per order dipindahkan ke endpoint kanonis **`GET /api/v1/orders/:id/receiving`**.

| Method | Path | Role | Deskripsi |
|---|---|---|---|
| `POST` | `/api/v1/receivings` | `CHECKER` *(wajib counter `PDC` tujuan order)*, `SUPER_ADMIN` | Konfirmasi terima barang 1x final via RPC `fn_create_receiving`. Body: `{ order_id, notes?, film_details: [{ order_film_detail_id, quantity_received, notes? }], attachments?: [{ path, file_name? }] }`. **Wajib ≥ 1 attachment** jika menghasilkan `PARTIAL_DELIVERED`. Otomatis tambah stok inventory PDC tujuan & pindah box kiriman → `AT_PDC`. |

---

## 16. Material Returns (`/api/v1/material-returns`)

| Method | Path | Role | Deskripsi |
|---|---|---|---|
| `POST` | `/api/v1/material-returns` | `PDC_STAFF` *(scoped)*, `SUPER_ADMIN` | Ajukan retur film via RPC `fn_create_material_return`: `{ counter_id, notes?, details: [{ order_film_detail_id, order_receiving_film_detail_id?, quantity, reason }], container_box_ids?: string[], attachments: [{ path, file_name? }] }`. **Foto wajib ≥ 1**; `container_box_ids` **opsional** (`0..N` box `AT_PDC`). |
| `GET` | `/api/v1/material-returns` | `PDC_STAFF` *(scoped)*, `CHECKER` *(scoped)*, `WAREHOUSE_STAFF`, `SUPERVISOR`, `SUPER_ADMIN` | List retur material (`?counter_id=&status=&from_date=&to_date=&page=&limit=`). (`DRIVER` ditolak `403`). |
| `GET` | `/api/v1/material-returns/:id` | Sama seperti list | Detail retur material termasuk `details`, `boxes`, `attachments`, dan link `replacement_order`. |
| `PATCH` | `/api/v1/material-returns/:id/confirm-received` | `WAREHOUSE_STAFF`, `SUPER_ADMIN` | Konfirmasi fisik tiba di Warehouse (`IN_TRANSIT -> RECEIVED_AT_WAREHOUSE`; box terkait → `AVAILABLE` @ Warehouse). |
| `PATCH` | `/api/v1/material-returns/:id/resolve` | `SUPERVISOR`, `SUPER_ADMIN` | Keputusan resolusi setelah `RECEIVED_AT_WAREHOUSE`: `{ decisions: [{ material_return_detail_id, resolution_status: 'WILL_REPLACE' \| 'NO_REPLACE' }] }`. Jika `WILL_REPLACE`, otomatis membuat Replacement Order (`status = APPROVED`). |

---

## 17. Inventory Complaints (`/api/v1/inventory-complaints`)

| Method | Path | Role | Deskripsi |
|---|---|---|---|
| `POST` | `/api/v1/inventory-complaints` | `PDC_STAFF` *(scoped)*, `SUPER_ADMIN` | Ajukan komplain item inventory via RPC `fn_create_inventory_complaint`: `{ order_id, order_inventory_detail_id, quantity_affected, reason, notes?, attachments: [{ path, file_name? }] }`. **Foto wajib ≥ 1**. Memicu FCM ke `SUPERVISOR` + `WAREHOUSE_STAFF` saja. |
| `GET` | `/api/v1/inventory-complaints` | `PDC_STAFF` *(scoped)*, `WAREHOUSE_STAFF`, `SUPERVISOR`, `SUPER_ADMIN` | List komplain inventory (`?counter_id=&status=&page=&limit=`). |
| `GET` | `/api/v1/inventory-complaints/:id` | Sama seperti list | Detail komplain termasuk foto `attachments` & `replacement_order`. |
| `PATCH` | `/api/v1/inventory-complaints/:id/resolve` | `SUPERVISOR`, `SUPER_ADMIN` | Resolusi komplain (`{ status: 'WILL_REPLACE' \| 'STOCK_ADJUSTMENT' \| 'REJECTED', resolution_notes }`). Bila `WILL_REPLACE`, otomatis membuat Replacement Order (`status = APPROVED`) dan memotong stok Warehouse. |

---

## 18. Attachments (`/api/v1/attachments`)

| Method | Path | Role | Deskripsi |
|---|---|---|---|
| `POST` | `/api/v1/attachments/upload-url` | `PDC_STAFF`, `CHECKER`, `WAREHOUSE_STAFF`, `SUPERVISOR`, `SUPER_ADMIN` | Generate signed upload URL ke bucket `wms-attachments` (`{ module_name: 'order_receivings' \| 'material_returns' \| 'inventory_complaints', file_name?, content_type: 'image/jpeg' \| 'image/png' \| 'image/webp', file_size <= 5242880 }`). |
| `POST` | `/api/v1/attachments/confirm` | Sama seperti upload-url | Lampirkan foto tambahan ke record yang sudah ada (`{ module_name, record_id, path, file_name? }`). |
| `GET` | `/api/v1/attachments` | `PDC_STAFF` *(milik/counter-nya)*, `CHECKER` *(counter-nya)*, `WAREHOUSE_STAFF`, `SUPERVISOR`, `SUPER_ADMIN` | List attachments (`?module_name=&record_id=`). |
| `DELETE` | `/api/v1/attachments/:id` | Pengupload (`PDC_STAFF`/`CHECKER`), `WAREHOUSE_STAFF`, `SUPERVISOR`, `SUPER_ADMIN` | Hapus attachment & file di Storage (ditolak `422` jika foto terakhir pada record wajib-foto). |

---

## 19. Notifications (`/api/v1/notifications`)

| Method | Path | Role | Deskripsi |
|---|---|---|---|
| `POST` | `/api/v1/notifications/tokens` | Semua Role Aktif | Register/update FCM device token (`{ fcm_token, platform: ANDROID \| IOS \| WEB, device_id }`). |
| `DELETE` | `/api/v1/notifications/tokens` | Semua Role Aktif | Unregister/nonaktifkan device token (`{ device_id }`). |

---

## 20. Audit Logs (`/api/v1/audit-logs`)

| Method | Path | Role | Deskripsi |
|---|---|---|---|
| `GET` | `/api/v1/audit-logs` | `SUPER_ADMIN` | Query log aktivitas (`?module_name=&record_id=&user_id=&action=&from_date=&to_date=&page=&limit=`). |
