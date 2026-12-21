# Dokumentasi Database — Warehouse Distribution Management System (WMS)

- **Versi Schema:** **1.0**
- **File SQL terkait:** [`wms_database_schema.sql`](./wms_database_schema.sql)
- **Referensi Arsitektur & PRD:** [`ARCHITECTURE.md`](./ARCHITECTURE.md) | [`PRD.md`](./PRD.md)

Dokumen ini merangkum struktur skema PostgreSQL v1.0 untuk Ordinex WMS: manajemen 6 role & approval user baru, master lokasi/counter/produk/armada, stok inventory multi-counter, siklus Order (dengan penyesuaian qty pra-approve, `CHECKER @ WAREHOUSE`, & `CHECKER @ PDC`), siklus Box independen & 360° tracking, Delivery Trip berurutan, Material Return (dengan box opsional & auto-replacement), Inventory Complaint, Attachments wajib foto, Audit Trail via RPC `app.current_user_id`, dan RLS default-deny.

---

## 1. Ringkasan Tabel & Views (v1.0)

| Kategori | Tabel / View | Ringkasan Desain |
|---|---|---|
| **Utility** | `document_sequences` | Generator nomor **bulanan per counter** zona waktu `Asia/Jakarta` (WIB) secara atomik (`ORD/{CODE}/{YYYYMM}/{0001}`, `RET/...`, `CMP/...`) |
| **Master** | `delivery_locations`, `counters` | Proteksi soft-delete bila ada order aktif, box, material return, atau komplain aktif |
| **Master** | `roles`, `users`, `user_counters` | 6 role final (`PDC_STAFF`, `SUPERVISOR`, `WAREHOUSE_STAFF`, `DRIVER`, `CHECKER`, `SUPER_ADMIN`), `users.role_id` nullable & `is_active DEFAULT FALSE` (`chk_users_active_requires_role`), `CHECKER` boleh `WAREHOUSE` atau `PDC` (tidak boleh campur) |
| **Master** | `vehicles`, `packages`, `film_products`, `package_positions` | `vehicles.img_url` untuk gambar paket kaca film per model mobil; trigger `validate_package_position_parents_active` mendukung cascade soft-delete `packages` |
| **Inventory** | `inventory_items`, `counter_inventory_stocks`, `inventory_stock_movements` | **Baru:** saldo stok per counter + ledger (`RESTOCK_IN`, `ORDER_OUT`, `ORDER_IN`, `USAGE_OUT`, `ADJUSTMENT`) |
| **Aset & Armada** | `container_boxes`, `fleet_vehicles` | `fleet_vehicles` diproteksi dari nonaktif/soft-delete jika terikat trip `PLANNED`/`ONGOING` |
| **Order** | `orders`, `order_film_requests`, `order_film_details`, `order_inventory_details` | Tambah `order_type` (`REGULAR`, `BACKORDER`, `REPLACEMENT`), status `READY_TO_SHIP`, `verified_by/at`, `requested_quantity` + `adjustment_notes`, partial unique index cegah double backorder, transisi balik `SCHEDULED -> READY_TO_SHIP`; trigger `trg_protect_order_inventory_details` (`INSERT/UPDATE/DELETE`) mengizinkan edit `order_inventory_details` selama `PENDING`, `APPROVED`, atau `PROCESSING` dan mengunci permanen sejak `READY_TO_SHIP` |
| **Box & Packing** | `order_box_usages`, `order_box_contents`, `order_box_returns`, `container_box_movements` | `order_box_returns` dukung `CANCELLED` (`cancelled_by/at`); `container_box_movements` tambah `material_return_id` dan `trip_id` di receiving/return |
| **Delivery** | `delivery_trips`, `trip_stops`, `trip_stop_orders`, `trip_stop_box_pickups` | 5 status `trip_stops` (`PENDING`, `ONGOING`, `ARRIVED`, `COMPLETED`, `CANCELLED` via `started_at`/`arrived_at`/`completed_at`/`cancelled_at`); trigger `sync_trip_stops_on_trip_start`, sequential stop (`ONGOING`/`ARRIVED`/`COMPLETED`), syarat semua order received sebelum stop `COMPLETED`, auto-complete `delivery_trips`, cascade `CANCELLED` & release order ke `READY_TO_SHIP` saat trip cancel |
| **Receiving** | `order_receivings`, `order_receiving_film_details`, `order_receiving_inventory_details` | Dijalankan via `fn_create_receiving` dengan foto wajib pada `PARTIAL_DELIVERED` & penambahan stok `ORDER_IN` di PDC |
| **Retur & Komplain** | `material_returns`, `material_return_boxes`, `material_return_details`, `trip_stop_material_returns`, `inventory_complaints` | **Baru:** `material_return_boxes` (box opsional untuk retur material) & `inventory_complaints` (komplain item inventory + auto replacement) |
| **Pendukung & Log** | `attachments`, `device_tokens`, `audit_logs` | `attachments` dibatasi untuk foto `order_receivings`, `material_returns`, `inventory_complaints` + `storage_path` |
| **Views** | `v_order_item_fulfillment`, `v_box_history`, `v_box_usage_history`, `v_box_return_usage_history` | **Baru:** `v_box_return_usage_history` & `v_box_history` diperkaya dengan `material_return_id`/`return_number` serta `from_counter_id`/`to_counter_id` untuk scoping (`security_invoker = on`) |

---

## 2. Daftar PostgreSQL RPC Resmi (23 Fungsi)

Seluruh RPC kritikal memanggil `PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);` agar `audit_logs.user_id` dan `container_box_movements.moved_by` selalu terisi secara atomik:

1. `fn_next_document_number(p_doc_type, p_counter_id, p_counter_code)` — format bulanan WIB `{DOC_TYPE}/{CODE}/{YYYYMM}/{0001}`
2. `fn_adjust_counter_stock(p_counter_id, p_item_id, p_movement_type, p_quantity, p_user_id, p_notes)`
3. `fn_approve_order(p_order_id, p_user_id, p_notes, p_film_adjustments, p_inventory_adjustments)` — penyesuaian qty pra-approve & transisi `PENDING -> APPROVED` (tanpa potong stok)
4. `fn_update_order_inventory_items(p_order_id, p_user_id, p_inventory_items)` — ganti/tambah/hapus `order_inventory_details` saat `PENDING`, `APPROVED`, atau `PROCESSING`
5. `fn_reject_order(p_order_id, p_user_id, p_reason)`
6. `fn_process_order(p_order_id, p_user_id)`
7. `fn_verify_order_packing(p_order_id, p_user_id)` — cek 100% film ter-pack, potong stok Warehouse (`ORDER_OUT`), & transisi `PROCESSING -> READY_TO_SHIP`
8. `fn_assign_box_to_order(p_order_id, p_box_id, p_user_id)`
9. `fn_unassign_box_from_order(p_order_id, p_box_usage_id, p_user_id)`
10. `fn_start_delivery_trip(p_trip_id, p_user_id)`
11. `fn_cancel_delivery_trip(p_trip_id, p_user_id)`
12. `fn_assign_order_to_stop(p_stop_id, p_order_id, p_user_id)`
13. `fn_unassign_order_from_stop(p_stop_id, p_order_id, p_user_id)`
14. `fn_create_receiving(p_order_id, p_user_id, p_notes, p_film_details, p_attachments)`
15. `fn_register_box_returns_batch(p_counter_id, p_box_ids, p_user_id)`
16. `fn_cancel_box_return(p_return_id, p_user_id)`
17. `fn_pickup_box_returns_batch(p_stop_id, p_return_ids, p_user_id)`
18. `fn_verify_box_return(p_return_id, p_user_id)`
19. `fn_admin_update_box_status(p_box_id, p_new_status, p_new_counter_id, p_notes, p_user_id)`
20. `fn_create_material_return(p_counter_id, p_user_id, p_notes, p_details, p_box_ids, p_attachments)`
21. `fn_pickup_material_returns_batch(p_stop_id, p_return_ids, p_user_id)`
22. `fn_confirm_material_return_received(p_return_id, p_user_id)`
23. `fn_resolve_material_return(p_return_id, p_user_id, p_decisions)`
24. `fn_create_inventory_complaint(p_order_id, p_detail_id, p_user_id, p_qty, p_reason, p_notes, p_attachments)`
25. `fn_resolve_inventory_complaint(p_complaint_id, p_user_id, p_status, p_notes)` — buat order `REPLACEMENT` berstatus `APPROVED` (stok dipotong saat `READY_TO_SHIP`)

---

## 3. Keamanan Row Level Security (RLS)

Seluruh tabel pada schema `public` mengaktifkan `ENABLE ROW LEVEL SECURITY` dengan kebijakan **default-deny** (tidak ada policy permisif untuk role `anon`/`authenticated`). Seluruh akses database dijalankan melalui Express Backend menggunakan `SUPABASE_SERVICE_ROLE_KEY`.
