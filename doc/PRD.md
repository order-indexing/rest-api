# Product Requirements Document (PRD) — Ordinex WMS Backend

- **Versi Dokumen:** 1.0
- **Status:** Final (API v1.0)
- **Tanggal:** 2026-12-09
- **Target Sistem:** REST API Backend (`/api/v1`) untuk Aplikasi Web Admin/Gudang/PDC & Mobile Driver/Checker

---

## 1. Ringkasan Produk & Tujuan Bisnis

Ordinex WMS adalah sistem manajemen distribusi barang untuk operasional pemasangan kaca film dan perlengkapan pendukung antara **1 Warehouse Pusat** dan **banyak Point of Distribution Counter (PDC)**.

**Masalah utama yang diselesaikan sistem:**
1. **Standardisasi Permintaan Barang dari PDC:** Pemesanan kaca film berbasis template paket mobil per PDC dengan fleksibilitas kuantitas per posisi, ditambah item non-film (inventory) beserta tracking stok per counter.
2. **Kontrol Berlapis (Approval, Packing, QC Checker, Delivery, Receiving):** Memastikan setiap pengiriman diperiksa di Warehouse (oleh Warehouse `CHECKER`) sebelum berangkat dan diperiksa fisiknya di PDC (oleh PDC `CHECKER`) saat tiba.
3. **Pelacakan Aset Container Box 360° & Retur Box Independen:** Memantau posisi box (`AVAILABLE`, `TRANSIT`, `AT_PDC`, `MAINTENANCE`, `UNAVAILABLE`), histori lengkap pemakaian (order, merk/tipe/posisi film, tanggal, lokasi, aktor), serta mendukung pendaftaran retur box kosong secara independen sebelum Driver tiba di lokasi.
4. **Penanganan Ketidaksesuaian (Backorder, Retur Material, Komplain Inventory):** Menjamin bukti foto wajib (`attachments`), histori audit lengkap (`audit_logs`), dan notifikasi real-time (FCM) di setiap titik kritis operasional.

---

## 2. Aktor & Matriks Role (6 Role Final)

> **Catatan Arsitektur Role:** Operasional menggunakan tepat **6 role final**: `SUPER_ADMIN`, `SUPERVISOR`, `PDC_STAFF`, `WAREHOUSE_STAFF`, `DRIVER`, dan `CHECKER`. Penjadwalan Trip dilakukan oleh `WAREHOUSE_STAFF`.

| Role Code | Nama Tampilan | Penempatan (`user_counters`) | Tanggung Jawab Utama |
|---|---|---|---|
| `SUPER_ADMIN` | Super Admin | Tidak wajib (akses global) | Mengelola seluruh master data, menyetujui registrasi user baru & assign role/counter, membaca `audit_logs`, dan akses supervisi penuh |
| `SUPERVISOR` | Supervisor | `WAREHOUSE` | Memimpin operasional lintas seluruh PDC; approve/reject Order `PENDING` (termasuk penyesuaian qty dengan catatan konfirmasi sebelum approve); memutuskan resolusi `material_returns` setelah `RECEIVED_AT_WAREHOUSE`; menyelesaikan `inventory_complaints` |
| `PDC_STAFF` | PDC Staff | `PDC` (bisa ≥ 1 PDC) | Melihat paket & order milik PDC-nya; membuat/edit/hapus Order `PENDING`; menekan tombol **Backorder** pada Order `PARTIAL_DELIVERED`; mendaftarkan/membatalkan Box Return (batch); mengajukan Retur Material (foto wajib, box opsional); mengajukan Komplain Inventory (foto wajib); mencatat pemakaian stok inventory harian di PDC (`USAGE_OUT`) |
| `WAREHOUSE_STAFF` | Warehouse Staff | `WAREHOUSE` (tepat 1 Warehouse) | Memproses Order (`APPROVED → PROCESSING`); packing film ke Container Box; membuat & mengelola Delivery Trip (`PLANNED`, assign/unassign order ke stop, cancel trip); memverifikasi kedatangan Box Return di Warehouse; mengonfirmasi penerimaan `material_returns` di Warehouse; restok (`RESTOCK_IN`) & penyesuaian stok inventory Warehouse; koreksi status manual Container Box |
| `DRIVER` | Driver | `WAREHOUSE` | Melihat trip miliknya; memulai perjalanan (`PLANNED → ONGOING`); menandai stop `ARRIVED` dan `COMPLETED` secara berurutan; melakukan pickup 1-langkah (batch) untuk Box Return & Material Return di stop PDC |
| `CHECKER` | Checker | `WAREHOUSE` **atau** `PDC` (bisa ≥ 1 PDC) | Role pengecekan fisik berbasis lokasi penugasan:<br>• **CHECKER @ `WAREHOUSE`:** Memeriksa hasil packing Warehouse dan memverifikasi kesiapan kirim (`PROCESSING → READY_TO_SHIP`, wajib 100% item film ter-pack).<br>• **CHECKER @ `PDC`:** Memeriksa fisik barang yang dibawa Driver saat tiba di PDC miliknya dan melakukan konfirmasi Receiving (`DELIVERY → DELIVERED \| PARTIAL_DELIVERED`, foto wajib jika `PARTIAL_DELIVERED`). |

---

## 3. Diagram Alur & State Machine

### 3.1 Lifecycle Order

```mermaid
stateDiagram-v2
    [*] --> PENDING: "PDC_STAFF buat order (wajib ≥ 1 paket film)"
    PENDING --> APPROVED: "SUPERVISOR approve (boleh adjust qty + catatan); stok WH berkurang"
    PENDING --> REJECTED: "SUPERVISOR reject (wajib reject_reason)"
    APPROVED --> PROCESSING: "WAREHOUSE_STAFF mulai packing"
    PROCESSING --> READY_TO_SHIP: "CHECKER @ WAREHOUSE verifikasi 100% packed"
    READY_TO_SHIP --> SCHEDULED: "WAREHOUSE_STAFF assign ke Trip Stop (PLANNED)"
    SCHEDULED --> READY_TO_SHIP: "WAREHOUSE_STAFF unassign order / cancel trip (PLANNED)"
    SCHEDULED --> DELIVERY: "DRIVER Start Trip (fn_start_delivery_trip)"
    DELIVERY --> DELIVERED: "CHECKER @ PDC receiving semua item pas; stok PDC bertambah"
    DELIVERY --> PARTIAL_DELIVERED: "CHECKER @ PDC receiving ada item film kurang (wajib foto)"
    PARTIAL_DELIVERED --> PENDING: "PDC_STAFF tekan tombol Backorder (maks 1x per order asal)"
```

### 3.2 Lifecycle Container Box (5 Tahap + Retur Material + Manual)

```mermaid
stateDiagram-v2
    [*] --> AVAILABLE: "Master Box dibuat (wajib current_counter_id)"
    AVAILABLE --> TRANSIT: "Packing Order (order_box_usages INSERT)"
    TRANSIT --> AVAILABLE: "Unassign box saat order masih PROCESSING"
    TRANSIT --> AT_PDC: "Order diterima (DELIVERED / PARTIAL_DELIVERED)"
    AT_PDC --> TRANSIT: "Driver pickup Box Return ATAU Material Return di stop PDC"
    TRANSIT --> AVAILABLE: "Verifikasi tiba di Warehouse (fn_verify_box_return / material_return confirmed)"
    AVAILABLE --> MAINTENANCE: "fn_admin_update_box_status"
    AVAILABLE --> UNAVAILABLE: "fn_admin_update_box_status"
    AT_PDC --> MAINTENANCE: "fn_admin_update_box_status"
    MAINTENANCE --> AVAILABLE: "fn_admin_update_box_status"
    UNAVAILABLE --> AVAILABLE: "fn_admin_update_box_status"
```

### 3.3 Lifecycle Delivery Trip & Stop Sequencing

```mermaid
flowchart LR
    P["Trip PLANNED (WAREHOUSE_STAFF buat & assign order)"] -->|"DRIVER tekan Start (maks 1 ONGOING per Driver & Armada)"| O["Trip ONGOING (orders -> DELIVERY)"]
    P -->|"WAREHOUSE_STAFF cancel"| C["Trip CANCELLED (orders -> READY_TO_SHIP; pickups/returns dilepas)"]
    O -->|"Stop 1..N berurutan: ARRIVED -> semua order received -> COMPLETED"| S["Semua Stop COMPLETED"]
    S -->|"Trigger otomatis DB"| D["Trip COMPLETED"]
```

### 3.4 Lifecycle Retur Material Film & Komplain Inventory

```mermaid
flowchart TD
    MR1["PENDING: PDC_STAFF ajukan retur (foto wajib, box 0..N opsional)"] -->|"Driver/WH tempel ke Trip Stop (atau angkut di PDC)"| MR2["IN_TRANSIT (box terkait -> TRANSIT)"]
    MR2 -->|"WAREHOUSE_STAFF konfirmasi terima"| MR3["RECEIVED_AT_WAREHOUSE (box terkait -> AVAILABLE @ WH)"]
    MR3 -->|"SUPERVISOR pilih WILL_REPLACE"| MR4["Auto-create REPLACEMENT Order (status APPROVED)"]
    MR3 -->|"SUPERVISOR pilih NO_REPLACE"| MR5["Selesai tanpa ganti"]

    IC1["PENDING: PDC_STAFF ajukan komplain inventory (foto wajib)"] -->|"SUPERVISOR selesaikan"| IC2["WILL_REPLACE (auto REPLACEMENT Order) / STOCK_ADJUSTMENT / REJECTED"]
```

---

## 4. Spesifikasi Kebutuhan Fungsional Lengkap (v1.0)

### FR-01: Autentikasi, Registrasi, User Approval, & Role Management
1. User mendaftar secara manual melalui Supabase Auth lalu menyinkronkan profil melalui `POST /api/v1/auth/register` (atau fallback trigger `auth.users`). User baru berstatus **`is_active = FALSE` dan `role_id = NULL`**.
2. Database menjaga invariant `CHECK (NOT is_active OR role_id IS NOT NULL)` — user tidak bisa aktif tanpa memiliki role.
3. Middleware `requireAuth` wajib memblokir (`403`) user yang `is_active = false`, `deleted_at IS NOT NULL`, atau `role_id IS NULL`.
4. `SUPER_ADMIN` menyetujui user baru lewat `PATCH /api/v1/users/:id/approve` (mengisi `role_id`, `is_active = true`, `approved_by`, `approved_at`, serta daftar `counter_ids` awal sesuai aturan role).
5. `GET /api/v1/users` wajib mendukung filter (`role_code`, `is_active`, `pending_approval`, `counter_id`, `search`) dan **pagination** (`page`, `limit`).
6. Endpoint profil pengguna dibakukan pada **`GET /api/v1/users/me`**.
7. Penambahan endpoint `POST /api/v1/auth/login-audit` untuk mencatat aktivitas `LOGIN` ke `audit_logs`.
8. Validasi `user_counters`:
   - `PDC_STAFF`: hanya boleh di-assign ke counter bertipe `PDC` (boleh banyak).
   - `WAREHOUSE_STAFF`, `SUPERVISOR`, `DRIVER`: hanya boleh di-assign ke counter `WAREHOUSE` (maksimal 1 karena hanya ada 1 Warehouse aktif).
   - `CHECKER`: boleh di-assign ke `WAREHOUSE` **atau** `PDC` (bisa ≥ 1 PDC, namun tidak boleh dicampur Warehouse dan PDC sekaligus pada 1 user).

### FR-02: Master Lokasi Pengiriman & Counter
1. CRUD + soft-delete untuk `delivery_locations` dan `counters` (`SUPER_ADMIN` untuk mutasi). Read `delivery-locations` dibatasi untuk `SUPER_ADMIN`, `SUPERVISOR`, `WAREHOUSE_STAFF`, dan `DRIVER`. Read `counters` dibatasi untuk role tersebut ditambah `CHECKER @ WAREHOUSE` (dengan field `location` & `location_id` disembunyikan agar tidak melihat alamat fisik PDC).
2. Maksimal hanya **1** counter aktif bertipe `WAREHOUSE` (`uq_counters_single_warehouse`). Banyak `PDC` boleh merujuk ke `location_id` yang sama.
3. **Proteksi soft-delete:** `counters` dan `delivery_locations` **dilarang** di-soft-delete jika masih memiliki:
   - Order aktif (`PENDING`, `APPROVED`, `PROCESSING`, `READY_TO_SHIP`, `SCHEDULED`, `DELIVERY`),
   - Container Box dengan `current_counter_id` di counter terkait (yang belum `deleted_at`), atau
   - Material Return / Inventory Complaint yang belum selesai (`PENDING`, `IN_TRANSIT`).

### FR-03: Master Kendaraan Customer, Produk Film, & Paket Film
1. CRUD + soft-delete `vehicles`, `film_products` (unik `brand + type_code`), `packages` (unik `counter_id + vehicle_id`, mendukung batch insert posisi), dan `package_positions`. Read `vehicles` dibatasi ke `SUPER_ADMIN`, `SUPERVISOR`, `WAREHOUSE_STAFF`; read `film-products` mengizinkan tambahan `CHECKER @ WAREHOUSE`.
2. **Scoping `PDC_STAFF` & PDC `CHECKER`:** Pada `GET /api/v1/packages` dan `GET /api/v1/packages/:id`, user dengan penugasan PDC hanya boleh melihat paket milik counter yang ditugaskan kepadanya (`CHECKER @ WAREHOUSE` & `DRIVER` ditolak `403`).
3. Tidak memerlukan fitur clone paket antar PDC.
4. Soft-delete `packages` wajib berjalan bersih tanpa bentrok dengan trigger `validate_package_position_parents_active`, dan endpoint GET tidak boleh mengembalikan posisi yang sudah soft-deleted.

### FR-04: Barang Non-Film (Inventory Items), Stok Multi-Counter, & Komplain Inventory
1. Master `inventory_items` (`name`, `unit`, `img_url`, upload gambar 2-tahap max 5 MB `jpeg/png/webp` ke bucket `inventory-images`). **Tidak ada manajemen harga** dan tidak perlu endpoint khusus hapus gambar.
2. **Manajemen Stok per Counter (`counter_inventory_stocks` & `inventory_stock_movements`):**
   - Setiap counter (`WAREHOUSE` dan tiap `PDC`) memiliki saldo stok tersendiri (`stock_quantity >= 0`) per `inventory_item_id`.
   - **Restok Warehouse (`RESTOCK_IN`):** Khusus counter `WAREHOUSE`, hanya boleh dilakukan oleh `WAREHOUSE_STAFF` atau `SUPER_ADMIN`.
   - **Pengurangan Otomatis saat Approve (`ORDER_OUT`):** Saat `SUPERVISOR` menyetujui Order (`PENDING → APPROVED`), stok `WAREHOUSE` otomatis berkurang sesuai kuantitas inventory pada order (gagal `422` jika stok Warehouse tidak mencukupi).
   - **Penambahan Otomatis di PDC saat Receiving (`ORDER_IN`):** Saat `CHECKER @ PDC` melakukan Receiving, stok `PDC` tujuan otomatis bertambah sesuai kuantitas inventory order (item inventory dianggap tidak memiliki status `PARTIAL_DELIVERED` pada receiving).
   - **Pemakaian Harian PDC (`USAGE_OUT`):** `PDC_STAFF` dapat mencatat pengurangan stok pemakaian operasional di PDC miliknya.
   - **Stock Adjustment (`ADJUSTMENT`):** `WAREHOUSE_STAFF` & `SUPER_ADMIN` dapat melakukan penyesuaian stok (dengan catatan alasan wajib).
3. **Komplain Inventory (`inventory_complaints`):**
   - Karena penerimaan inventory tidak memakai `PARTIAL_DELIVERED`, jika barang inventory yang diterima di PDC kurang atau rusak, `PDC_STAFF` dapat mengajukan komplain terkait `order_id` + `order_inventory_detail_id` dengan **lampiran foto wajib (`attachments`)**.
   - `SUPERVISOR` menyelesaikan komplain dengan pilihan:
     - `WILL_REPLACE` → sistem **otomatis membuatkan Replacement Order** (`order_type = 'REPLACEMENT'`, `status = 'APPROVED'`) untuk item inventory kekurangan/pengganti (dan memotong stok Warehouse saat approved);
     - `STOCK_ADJUSTMENT` → selesai dengan penyesuaian catatan/stok;
     - `REJECTED` → ditolak dengan catatan.
   - **Aturan Notifikasi Khusus:** Pengajuan komplain inventory hanya mengirim notifikasi ke `SUPERVISOR` dan `WAREHOUSE_STAFF` (**tidak** ke `CHECKER` Warehouse).

### FR-05: Master Armada Pengiriman (Fleet Vehicles)
1. CRUD + soft-delete `fleet_vehicles` (`plate_number`, `vehicle_type`, `capacity_description`). `GET /api/v1/fleet-vehicles` hanya untuk role Warehouse/Driver; `GET /api/v1/fleet-vehicles/:id` mengizinkan `PDC_STAFF` & `CHECKER @ PDC` secara scoped (hanya armada yang memiliki trip menuju lokasi PDC mereka).
2. **Proteksi Armada Terikat Trip:** Armada yang sedang terikat pada `delivery_trips` berstatus `PLANNED` atau `ONGOING` **tidak boleh** dinonaktifkan (`is_active = false`) maupun di-soft-delete.

### FR-06: Aset Container Box & Pelacakan 360°
1. CRUD + soft-delete `container_boxes` (`SUPER_ADMIN`) + pagination pada `GET /api/v1/boxes` dan seluruh endpoint riwayat box (`history`, `usage-history`). `GET /api/v1/boxes` & `GET /api/v1/boxes/:id` di-scope ketat untuk `PDC_STAFF`/`CHECKER @ PDC` dan `DRIVER` (hanya box pada trip/pickup miliknya).
2. **Perubahan Status Manual (`fn_admin_update_box_status`):** Dapat dilakukan oleh `SUPER_ADMIN` dan **`WAREHOUSE_STAFF`** (untuk menandai `MAINTENANCE`, `UNAVAILABLE`, mengembalikan ke `AVAILABLE`, atau koreksi `current_counter_id`). Dilarang mengubah status/lokasi lewat `UPDATE` langsung tanpa RPC.
3. **Pelacakan Box 360° (`GET /api/v1/boxes/:id/tracking` & views):**
   - Menyajikan posisi dan status box terkini (`box_code`, `status`, `current_counter`).
   - Menyajikan timeline pergerakan lengkap (`container_box_movements`): tanggal/waktu, status asal → tujuan, counter asal → tujuan, `order_id` + `order_number`, `trip_id` + `trip_date`, `material_return_id` + `return_number`, `moved_by` + nama aktor, dan **rincian isi kaca film** (`position_name`, `film_brand`, `film_type_code`, `quantity`) bila terkait pengiriman Order maupun Retur Material.

### FR-07: Permintaan Barang (Order), Penyesuaian Qty Pra-Approve, & Manual Backorder
1. **Aturan Komposisi Order:** Order reguler (`order_type = 'REGULAR'`) **wajib menyertakan minimal 1 `film_requests`**. Item inventory bersifat tambahan opsional (tidak boleh membuat order reguler hanya inventory tanpa film).
2. **Penyesuaian Qty Sebelum Diproses (Sesuai Kesepakatan):**
   - Saat `PDC_STAFF` membuat Order `PENDING`, sistem menyimpan `requested_quantity` sebagai angka permintaan asli yang tidak berubah.
   - Sebelum/saat melakukan `APPROVE`, **`SUPERVISOR`** dapat menyesuaikan kuantitas item film maupun item inventory (baik dikurangi maupun ditambah, `> 0`) dengan **catatan konfirmasi wajib**.
   - Begitu Order berubah menjadi **`APPROVED`**, kuantitas item kaca film terkunci permanen (`total_quantity`), sementara item inventory (`order_inventory_details`) masih dapat diubah (tambah/ubah qty/hapus) selama `PENDING`, `APPROVED`, atau `PROCESSING` oleh `PDC_STAFF` (counter terkait), `WAREHOUSE_STAFF`, `SUPERVISOR`, atau `SUPER_ADMIN`. Stok inventory Warehouse baru dipotong atomik saat `CHECKER @ WAREHOUSE` memverifikasi order ke **`READY_TO_SHIP`**.
3. **Penomoran Dokumen Aman Concurrency:** Nomor `{DOC_TYPE}/{COUNTER_CODE}/{YYYYMM}/{0001}` (`ORD`, `RET`, `CMP`) dengan reset **bulanan per counter** zona waktu **`Asia/Jakarta` (WIB)** di-generate oleh fungsi DB atomik berbasis tabel `document_sequences` (`ON CONFLICT ... DO UPDATE`) agar kebal terhadap concurrent insert dan soft-delete.
4. **Tombol Manual Backorder (`POST /api/v1/orders/:id/backorder`):**
   - Bukan trigger otomatis DB, melainkan aksi tombol oleh `PDC_STAFF` pada Order berstatus `PARTIAL_DELIVERED`.
   - Membuat Order baru (`order_type = 'BACKORDER'`, `parent_order_id = order_asal.id`, status awal `PENDING`) berdasarkan sisa `outstanding_quantity` di `v_order_item_fulfillment`.
   - Dibatasi **maksimal 1 kali** per order asal (dijaga constraint DB partial unique index `WHERE order_type = 'BACKORDER' AND deleted_at IS NULL`). Jika sisa outstanding kebetulan hanya item inventory, backorder tetap diizinkan.

### FR-08: Warehouse Processing, Packing Box, & Verifikasi Warehouse Checker
1. `WAREHOUSE_STAFF` memulai proses Order (`APPROVED → PROCESSING`, mencatat `processed_by` & `processed_at`).
2. `WAREHOUSE_STAFF` mengalokasikan Container Box `AVAILABLE` ke Order (`order_box_usages`, box → `TRANSIT`), mengisi isi film (`order_box_contents`, qty total per item ≤ `total_quantity`), dan dapat melepas box selama Order masih `PROCESSING` (box → `AVAILABLE` di Warehouse + tercatat di histori).
3. **Verifikasi Kesiapan oleh `CHECKER @ WAREHOUSE` (`PATCH /api/v1/orders/:id/verify-packing`):**
   - Memvalidasi bahwa user memiliki role `CHECKER` yang ditugaskan ke counter **`WAREHOUSE`** (atau `SUPER_ADMIN`).
   - Memvalidasi bahwa seluruh item film pada Order sudah **100% ter-pack** ke dalam Container Box (`is_fully_packed === true`).
   - Memotong stok inventory `WAREHOUSE` (`ORDER_OUT`) secara atomik dalam transaksi RPC yang sama (termasuk untuk order `REPLACEMENT` hasil komplain inventory, mencegah double-deduction) dan mengunci permanen `order_inventory_details`.
   - Mengubah status Order dari **`PROCESSING → READY_TO_SHIP`** dan mencatat `verified_by` & `verified_at`.
4. Hanya Order berstatus **`READY_TO_SHIP`** yang boleh dijadwalkan ke Trip Stop oleh `WAREHOUSE_STAFF`.

### FR-09: Penerimaan Barang di PDC (Receiving oleh PDC Checker)
1. Yang berhak melakukan konfirmasi Receiving (`POST /api/v1/receivings`) adalah **`CHECKER` yang ditugaskan ke counter PDC tujuan Order** (dan `SUPER_ADMIN`). Pembacaan hasil receiving menggunakan endpoint kanonis `GET /api/v1/orders/:id/receiving`.
2. Order wajib berstatus `DELIVERY`. Konfirmasi bersifat **1 kali final** (tidak bisa diedit setelah submit).
3. Untuk item film, `CHECKER` menginput `quantity_received` per posisi. Untuk item inventory, seluruh kuantitas order dicatat diterima sesuai jumlah order (komplain selisih inventory ditangani lewat FR-04 `inventory_complaints`).
4. **Foto Wajib saat `PARTIAL_DELIVERED`:** Jika hasil kalkulasi item film menghasilkan `PARTIAL_DELIVERED` (`quantity_received < total_quantity`), request **wajib** menyertakan minimal 1 foto `attachments` yang sudah terverifikasi di Storage; jika tidak, transaksi ditolak (`422`).
5. Trigger/RPC otomatis memindahkan semua Container Box pengiriman Order (`TRANSIT`) menjadi `AT_PDC` di `counter_id` tujuan dengan konteks `order_id`, `trip_id`, dan `moved_by`.

### FR-10: Retur Container Box Kosong (Independen dari Order)
1. Siklus **100% terpisah dari Order** — `box_return_ids` tidak pernah ada pada `POST/PATCH /api/v1/orders`.
2. `PDC_STAFF` melihat daftar box siap retur (`AT_PDC` di counter-nya yang belum `PENDING` di `order_box_returns` dan tidak sedang terikat `material_returns` aktif).
3. **Batch Registration:** `PDC_STAFF` dapat mendaftarkan 1 atau banyak box sekaligus (`POST /api/v1/boxes/returns` dengan `container_box_ids[]`).
4. **Pembatalan oleh PDC:** `PDC_STAFF` dapat membatalkan pendaftaran retur selama status masih `PENDING` dan belum di-pickup Driver (`PATCH /api/v1/boxes/returns/:returnId/cancel` → status `CANCELLED`).
5. **Pickup 1-Langkah (Batch) oleh Driver:** Menggunakan 1 endpoint kanonis `POST /api/v1/deliveries/stops/:stopId/box-pickups` (menerima `order_box_return_ids[]`, khusus `DRIVER` & `SUPER_ADMIN`), mengubah status box terkait `AT_PDC → TRANSIT` dengan `trip_id` & `moved_by` Driver.
6. **Verifikasi di Warehouse:** `WAREHOUSE_STAFF` memverifikasi kedatangan box melalui RPC `fn_verify_box_return` (mengisi `returned_at`, status retur → `RETURNED`, box → `AVAILABLE` di Warehouse, histori lengkap tercatat).

### FR-11: Penjadwalan & Eksekusi Delivery Trip
1. `WAREHOUSE_STAFF` melihat daftar Driver aktif (`GET /api/v1/deliveries/drivers`) lalu membuat Trip (`PLANNED`), menentukan `driver_id`, `fleet_vehicle_id`, `trip_date`, `estimated_departure`, dan daftar `stops` (`location_id`, `sequence_number`).
2. **Aturan Trip & Stop:**
   - **Setiap stop wajib memiliki minimal 1 Order** yang ditugaskan sebelum Trip dimulai (penjemputan Box Return / Material Return menumpang pada stop pengiriman Order).
   - `WAREHOUSE_STAFF` dapat meng-assign Order `READY_TO_SHIP` ke stop (`SCHEDULED`) dan **melepas 1 Order tertentu** dari stop selama Trip masih `PLANNED` (`DELETE /api/v1/deliveries/stops/:stopId/orders/:orderId`, Order kembali ke `READY_TO_SHIP`).
   - **Cancel Trip (`PLANNED → CANCELLED`):** Otomatis mengubah seluruh `trip_stops` menjadi **`CANCELLED`** (`cancelled_at`), serta melepas seluruh Order (kembali `READY_TO_SHIP`), pickup box, & retur material tanpa menghapus `order_box_returns`/`material_returns`.
   - **Mulai Trip (`DRIVER` tekan Start — tidak ada cron auto-start):** Trip berubah `PLANNED → ONGOING`, **seluruh `trip_stops` pada trip serentak berubah `PENDING → ONGOING`** (`started_at`), dan seluruh Order menjadi `DELIVERY`. Ditolak (`409`) jika Driver atau Armada masih memiliki trip `ONGOING` lain.
   - **Urutan Stop Ketat:** Driver wajib memanggil `arrive` (`ONGOING → ARRIVED`) dan `complete` (`ARRIVED → COMPLETED`) secara berurutan sesuai `sequence_number`. Stop baru boleh `COMPLETED` setelah **seluruh Order pada stop tersebut berstatus `DELIVERED` atau `PARTIAL_DELIVERED`**.
   - **Auto-Complete Trip:** Begitu stop terakhir pada trip menjadi `COMPLETED`, status `delivery_trips` otomatis berubah menjadi `COMPLETED`.

### FR-12: Retur Material Film (dengan Box Opsional & Auto-Replacement)
1. `PDC_STAFF` mengajukan `material_returns` (`RET/{COUNTER_CODE}/{YYYYMM}/{0001}`) untuk item film yang sudah pernah diterima (`<= quantity_received`), dengan:
   - **Lampiran foto wajib** (`attachments`, minimal 1 foto).
   - **Container Box opsional (`0..N` box via `material_return_boxes`):** Diisi jika material tidak rusak/masih layak masuk box agar bisa di-track sampai gudang; dikosongkan jika material rusak sehingga tidak memakai box. Box yang dipilih harus `AT_PDC` di counter pemohon dan belum dipakai antrean retur lain.
2. **Pengangkutan di Trip Stop:** Mengikuti pola Box Return — dapat dilihat pada daftar pending di stop PDC, ditempel/diangkut via Trip Stop (`DRIVER` saat kunjungan atau `WAREHOUSE_STAFF` saat penjadwalan), memindahkan `material_returns.status` → `IN_TRANSIT` serta box terkait → `TRANSIT`.
3. **Penerimaan di Warehouse:** `WAREHOUSE_STAFF` mengonfirmasi kedatangan fisik di Warehouse (`RECEIVED_AT_WAREHOUSE`), otomatis mengembalikan box terkait (jika ada) menjadi `AVAILABLE` di Warehouse.
4. **Resolusi oleh `SUPERVISOR`:** Hanya boleh dilakukan setelah status `RECEIVED_AT_WAREHOUSE`. Jika dipilih `WILL_REPLACE`, sistem **langsung membuat `REPLACEMENT` Order baru** berstatus `APPROVED` (`parent_order_id = order_asal.id`, `requester_id = material_returns.requested_by`, `approved_by = supervisor_id`).

### FR-13: Attachments (Foto Kendala)
1. Hanya berlaku untuk modul **`order_receivings`**, **`material_returns`**, dan **`inventory_complaints`**.
2. Hanya menerima **file foto** (`image/jpeg`, `image/png`, `image/webp`, maksimal **5 MB** — PDF ditolak) via mekanisme 2-tahap signed upload URL ke bucket `wms-attachments`.
3. Untuk record yang mewajibkan foto (`PARTIAL_DELIVERED` receiving, `material_returns`, `inventory_complaints`), upload diverifikasi ada di Storage sebelum record induk disimpan, dan penghapusan foto terakhir ditolak (`422`).
4. Akses lihat/hapus diberikan kepada pengupload (`PDC_STAFF`/`CHECKER` pada counter miliknya), `WAREHOUSE_STAFF`, `SUPERVISOR`, dan `SUPER_ADMIN`.

### FR-14: Push Notifications (FCM)
Mengirim notifikasi non-blocking melalui Firebase Cloud Messaging berdasarkan matriks pada Bagian 5.

### FR-15: Audit Trail & Monitoring
1. Seluruh aksi mutasi kritikal mengeksekusi `set_config('app.current_user_id', ...)` di dalam RPC PostgreSQL agar 16+ trigger `audit_logs` dan `fn_record_box_movement()` selalu mencatat `user_id`/`moved_by` secara akurat tanpa duplikasi baris.
2. `GET /api/v1/audit-logs` khusus **`SUPER_ADMIN`**, mendukung filter (`module_name`, `record_id`, `user_id`, `action`, `from_date`, `to_date`) dan pagination.

### FR-16: Keamanan Supabase (RLS) & Stabilitas Runtime
1. Mengaktifkan **RLS default-deny** pada seluruh tabel di PostgreSQL (karena seluruh akses berasal dari Express Backend via `service_role`).
2. Menerapkan CORS allowlist, header versi API (`X-API-Version: 1.0`), correlation ID (`X-Request-Id`), 404 handler, dan global error handler seragam.

---

## 5. Matriks Push Notification (FCM) Final

| # | Event Bisnis | Penerima Notifikasi | Data Payload Utama |
|---|---|---|---|
| 1 | User baru mendaftar (`role_id = NULL`, `is_active = FALSE`) | Semua `SUPER_ADMIN` aktif | `user_id`, `type: USER_REGISTERED` |
| 2 | User disetujui & diberi role | User bersangkutan | `role_code`, `type: USER_APPROVED` |
| 3 | Order baru dibuat (`PENDING`) | Semua `SUPERVISOR` aktif | `order_id`, `order_number`, `counter_id` |
| 4 | Order disetujui (`APPROVED`) *(termasuk jika ada penyesuaian qty)* | `PDC_STAFF` pemohon + semua `WAREHOUSE_STAFF` aktif | `order_id`, `order_number`, `qty_adjusted` |
| 4b | Item inventory Order diubah saat `APPROVED` / `PROCESSING` | Semua `WAREHOUSE_STAFF` & `SUPERVISOR` aktif | `type: ORDER_INVENTORY_UPDATED`, `order_id`, `order_number`, `counter_id`, `status` |
| 5 | Order ditolak (`REJECTED`) | `PDC_STAFF` pemohon | `order_id`, `order_number`, `reject_reason` |
| 6 | Warehouse selesai packing (`PROCESSING` siap cek) | Semua `CHECKER` yang di-assign ke `WAREHOUSE` | `order_id`, `order_number` |
| 7 | `CHECKER @ WAREHOUSE` memverifikasi packing (`READY_TO_SHIP`) | Semua `WAREHOUSE_STAFF` aktif | `order_id`, `order_number` |
| 8 | Trip dibuat (`PLANNED`) / Order dijadwalkan ke Trip | `DRIVER` yang ditugaskan | `trip_id`, `trip_date` |
| 9 | Trip dimulai (`ONGOING` / Order `DELIVERY`) | Semua `PDC_STAFF` & `CHECKER` di PDC tujuan pada trip tsb | `trip_id`, `order_id`, `counter_id` |
| 9b | Driver tiba di Trip Stop (`ARRIVED`) | Semua `PDC_STAFF` & `CHECKER` aktif yang ditugaskan ke counter PDC aktif pada `stop.location_id` (deduplikasi per `user_id`) | `type: DRIVER_ARRIVED`, `trip_id`, `stop_id`, `location_id`, `location_name`, `sequence_number` |
| 10 | Order diterima (`DELIVERED` / `PARTIAL_DELIVERED`) | `SUPERVISOR` + `WAREHOUSE_STAFF` + `PDC_STAFF` counter tujuan *(+ `CHECKER @ WAREHOUSE` hanya jika `PARTIAL_DELIVERED`)* | `order_id`, `status`, `receiving_id` |
| 11 | Box Return didaftarkan (`PENDING`) | `DRIVER` (jika ada trip `PLANNED`/`ONGOING` ke lokasi PDC tsb) + `WAREHOUSE_STAFF` | `counter_id`, `box_count` |
| 12 | Material Return diajukan (`PENDING`) | `SUPERVISOR` + `WAREHOUSE_STAFF` + `DRIVER` (jika ada trip `PLANNED`/`ONGOING` ke lokasi PDC tsb) | `material_return_id`, `return_number` |
| 13 | Material Return tiba di Warehouse (`RECEIVED_AT_WAREHOUSE`) | `SUPERVISOR` + `CHECKER @ WAREHOUSE` | `material_return_id`, `return_number` |
| 14 | Resolusi Material Return (`WILL_REPLACE` / `NO_REPLACE`) | `PDC_STAFF` pemohon *(+ `WAREHOUSE_STAFF` jika `WILL_REPLACE`)* | `material_return_id`, `resolution_status`, `replacement_order_id` |
| 15 | Komplain Inventory diajukan | **`SUPERVISOR` + `WAREHOUSE_STAFF` saja** *(tidak ke `CHECKER @ WAREHOUSE`)* | `complaint_id`, `complaint_number`, `order_id` |
| 16 | Komplain Inventory diselesaikan | `PDC_STAFF` pemohon *(+ `WAREHOUSE_STAFF` jika `WILL_REPLACE`)* | `complaint_id`, `resolution_status`, `replacement_order_id` |

---

## 6. Acceptance Criteria (v1.0)

1. Schema [`doc/wms_database_schema.sql`](./wms_database_schema.sql) v1.0 dapat dieksekusi bersih pada PostgreSQL 16/17 tanpa error, mencakup seluruh tabel, trigger, RPC, view, dan RLS.
2. Seluruh modul di `src/modules/` mengikuti arsitektur 6-file standar dengan service berbasis exported functions dan validasi Zod v4 (`error.issues`).
3. Seluruh transaksi kritikal berjalan atomik via PostgreSQL RPC dan mencatat `audit_logs.user_id` serta `container_box_movements.moved_by` tanpa duplikasi baris.
4. `npm run typecheck`, `npm run lint`, `npm test`, dan `npm run build` seluruhnya lulus 100%, dengan cakupan unit test untuk seluruh endpoint beserta aturan Least-Privilege RBAC & scoping.
5. Seluruh dokumen (`AGENTS.md`, `doc/PRD.md`, `doc/ARCHITECTURE.md`, `doc/API_CONTRACT.md`, `doc/CONVENTIONS.md`, `doc/database_documentation.md`) serta koleksi `bruno/` sinkron 100% dengan `/api/v1`.
