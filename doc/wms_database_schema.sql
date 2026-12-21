-- =====================================================================
-- WAREHOUSE DISTRIBUTION MANAGEMENT SYSTEM (WMS)
-- PostgreSQL Database Schema - v1.0
-- Dokumentasi lengkap tiap tabel, kolom, trigger, RPC, & RLS:
-- lihat database_documentation.md
-- =====================================================================

-- =====================================================================
-- 0. EXTENSION
-- =====================================================================
DO $$
BEGIN
    CREATE EXTENSION IF NOT EXISTS pgcrypto;
EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'Tidak punya privilege untuk CREATE EXTENSION pgcrypto. '
                 'Lanjutkan hanya jika gen_random_uuid() sudah tersedia '
                 '(built-in di PostgreSQL 13 ke atas / sudah diaktifkan DBA).';
END $$;

-- =====================================================================
-- 0a. CLEANUP (idempotent - aman dijalankan ulang)
-- =====================================================================

DROP VIEW IF EXISTS
    v_order_item_fulfillment,
    v_box_history,
    v_box_usage_history,
    v_box_return_usage_history
    CASCADE;

DROP TABLE IF EXISTS
    audit_logs, device_tokens, attachments,
    inventory_complaints, inventory_stock_movements, counter_inventory_stocks,
    order_receiving_film_details, order_receiving_inventory_details, order_receivings,
    trip_stop_material_returns, material_return_boxes, material_return_details, material_returns,
    trip_stop_box_pickups, trip_stop_orders, trip_stops,
    order_box_contents, order_box_returns, order_box_usages, container_box_movements,
    delivery_trips, fleet_vehicles, container_boxes, order_inventory_details,
    order_film_details, order_film_requests, orders, document_sequences,
    inventory_items, package_positions, packages, film_products, vehicles,
    user_counters, users, roles, counters, delivery_locations
    CASCADE;

DROP FUNCTION IF EXISTS
    trg_set_updated_at, trg_validate_user_counter_role,
    trg_validate_role_change_counter_compatibility,
    trg_protect_counter_soft_delete, trg_protect_location_soft_delete,
    trg_protect_fleet_vehicle_active_trip,
    trg_protect_approved_orders, trg_validate_order_counter_is_pdc,
    trg_validate_order_counter_active, trg_validate_order_status_transition,
    trg_validate_requester_counter_access,
    trg_validate_order_film_request_package_counter,
    trg_validate_order_film_request_package_active,
    trg_protect_order_film_requests, trg_protect_order_inventory_details,
    trg_protect_order_film_details, trg_sync_order_film_details_quantity,
    trg_set_requested_quantity_inventory,
    trg_validate_package_parents_active, trg_validate_package_position_parents_active,
    trg_validate_stop_location_has_pdc,
    trg_validate_stop_order_location_match,
    trg_validate_stop_sequential_execution,
    trg_auto_complete_delivery_trip,
    trg_sync_trip_stops_on_trip_start,
    trg_validate_stop_box_pickup_location_match,
    trg_validate_box_pickup_not_returned,
    trg_transition_box_on_pickup,
    fn_next_document_number,
    fn_record_box_movement,
    fn_admin_update_box_status,
    fn_approve_order,
    fn_update_order_inventory_items,
    fn_reject_order,
    fn_process_order,
    fn_verify_order_packing,
    fn_assign_box_to_order,
    fn_unassign_box_from_order,
    fn_start_delivery_trip,
    fn_cancel_delivery_trip,
    fn_assign_order_to_stop,
    fn_unassign_order_from_stop,
    fn_create_receiving,
    fn_register_box_returns_batch,
    fn_cancel_box_return,
    fn_pickup_box_returns_batch,
    fn_verify_box_return,
    fn_create_material_return,
    fn_pickup_material_returns_batch,
    fn_confirm_material_return_received,
    fn_resolve_material_return,
    fn_create_inventory_complaint,
    fn_resolve_inventory_complaint,
    fn_adjust_counter_stock,
    trg_compute_order_film_detail_quantity,
    trg_validate_box_content_order_match,
    trg_validate_box_content_quantity,
    trg_validate_box_usage_status, trg_transition_box_on_usage,
    trg_validate_order_box_return_counter_is_pdc,
    trg_validate_box_return_order_counter_match,
    trg_validate_box_return_at_pdc, trg_transition_box_on_return,
    trg_validate_container_box_counter_active,
    trg_transition_boxes_on_order_delivered,
    trg_validate_receiving_film_order_match,
    trg_validate_receiving_film_quantity,
    trg_validate_receiving_inventory_order_match,
    trg_validate_receiving_inventory_quantity,
    trg_sync_order_receiving_status,
    trg_validate_material_return_counter_is_pdc,
    trg_validate_material_return_counter_active,
    trg_validate_material_return_requester_access,
    trg_validate_material_return_box_at_pdc,
    trg_sync_return_status_received,
    trg_validate_return_detail_counter_match,
    trg_validate_return_detail_quantity,
    trg_validate_return_receiving_detail_match,
    trg_validate_replacement_order_counter_match,
    trg_validate_stop_return_location_match,
    trg_sync_return_status_in_transit,
    trg_release_trip_stops_on_cancel,
    trg_audit_log_generic, trg_audit_log_orders, trg_audit_log_receiving,
    trg_audit_log_box_return, trg_audit_log_material_returns,
    trg_audit_log_inventory_complaints,
    trg_validate_box_return_usage_match,
    trg_cancel_box_returns_on_order_reject,
    trg_log_box_movement
    CASCADE;

DROP TYPE IF EXISTS
    counter_type, order_status, order_type, box_status, box_return_status,
    trip_status, trip_stop_status, receiving_status, audit_action,
    return_status, return_reason, return_resolution_status,
    stock_movement_type, complaint_status
    CASCADE;

-- =====================================================================
-- 0b. ENUM TYPES
-- =====================================================================

CREATE TYPE counter_type AS ENUM ('WAREHOUSE', 'PDC');

CREATE TYPE order_status AS ENUM (
    'PENDING', 'APPROVED', 'REJECTED', 'PROCESSING', 'READY_TO_SHIP',
    'SCHEDULED', 'DELIVERY', 'DELIVERED', 'PARTIAL_DELIVERED'
);

CREATE TYPE order_type AS ENUM ('REGULAR', 'BACKORDER', 'REPLACEMENT');

CREATE TYPE box_status AS ENUM (
    'AVAILABLE', 'TRANSIT', 'AT_PDC', 'MAINTENANCE', 'UNAVAILABLE'
);

CREATE TYPE box_return_status AS ENUM ('PENDING', 'RETURNED', 'CANCELLED');

CREATE TYPE trip_status AS ENUM ('PLANNED', 'ONGOING', 'COMPLETED', 'CANCELLED');

CREATE TYPE trip_stop_status AS ENUM ('PENDING', 'ONGOING', 'ARRIVED', 'COMPLETED', 'CANCELLED');

CREATE TYPE receiving_status AS ENUM ('DELIVERED', 'PARTIAL_DELIVERED');

CREATE TYPE audit_action AS ENUM (
    'CREATE', 'UPDATE', 'DELETE', 'APPROVE', 'REJECT', 'PROCESS', 'VERIFY_PACKING',
    'SCHEDULE', 'DELIVERY', 'RECEIVING', 'RETURN_BOX', 'RETURN_MATERIAL',
    'INVENTORY_COMPLAINT', 'STOCK_MOVEMENT', 'CANCEL', 'LOGIN'
);

CREATE TYPE return_status AS ENUM ('PENDING', 'IN_TRANSIT', 'RECEIVED_AT_WAREHOUSE');

CREATE TYPE return_reason AS ENUM (
    'DAMAGED', 'WRONG_ITEM', 'EXCESS_QUANTITY', 'DEFECT_FOUND_LATER', 'OTHER'
);

CREATE TYPE return_resolution_status AS ENUM (
    'PENDING_DECISION', 'WILL_REPLACE', 'NO_REPLACE'
);

CREATE TYPE stock_movement_type AS ENUM (
    'RESTOCK_IN', 'ORDER_OUT', 'ORDER_IN', 'USAGE_OUT', 'ADJUSTMENT'
);

CREATE TYPE complaint_status AS ENUM (
    'PENDING', 'WILL_REPLACE', 'STOCK_ADJUSTMENT', 'REJECTED'
);

-- =====================================================================
-- 0c. UTILITY: generic updated_at & document sequence
-- =====================================================================

CREATE FUNCTION trg_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TABLE document_sequences (
    doc_type    VARCHAR(10) NOT NULL,
    counter_id  UUID NOT NULL,
    seq_date    DATE NOT NULL,
    last_seq    INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (doc_type, counter_id, seq_date)
);

CREATE FUNCTION fn_next_document_number(
    p_doc_type      VARCHAR(10),
    p_counter_id    UUID,
    p_counter_code  VARCHAR(30)
) RETURNS VARCHAR(40) AS $$
DECLARE
    v_month_start DATE := date_trunc('month', (now() AT TIME ZONE 'Asia/Jakarta'))::date;
    v_seq         INTEGER;
BEGIN
    INSERT INTO document_sequences (doc_type, counter_id, seq_date, last_seq)
    VALUES (p_doc_type, p_counter_id, v_month_start, 1)
    ON CONFLICT (doc_type, counter_id, seq_date)
    DO UPDATE SET last_seq = document_sequences.last_seq + 1
    RETURNING last_seq INTO v_seq;

    RETURN p_doc_type || '/' || p_counter_code || '/' || to_char(v_month_start, 'YYYYMM') || '/' || lpad(v_seq::text, 4, '0');
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

-- =====================================================================
-- 1. DELIVERY LOCATIONS
-- =====================================================================

CREATE TABLE delivery_locations (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            VARCHAR(150) NOT NULL,
    address         TEXT,
    latitude        NUMERIC(10, 7),
    longitude       NUMERIC(10, 7),
    phone_number    VARCHAR(30),
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at      TIMESTAMPTZ
);

CREATE INDEX idx_delivery_locations_is_active ON delivery_locations (is_active);

CREATE TRIGGER set_updated_at_delivery_locations
    BEFORE UPDATE ON delivery_locations
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- =====================================================================
-- 2. COUNTERS (Warehouse & PDC)
-- =====================================================================

CREATE TABLE counters (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    type            counter_type NOT NULL,
    code            VARCHAR(30)  NOT NULL,
    name            VARCHAR(150) NOT NULL,
    location_id     UUID NOT NULL REFERENCES delivery_locations(id),
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at      TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_counters_code_active
    ON counters (code) WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX uq_counters_single_warehouse
    ON counters (type) WHERE type = 'WAREHOUSE' AND deleted_at IS NULL;

CREATE INDEX idx_counters_type ON counters (type) WHERE deleted_at IS NULL;
CREATE INDEX idx_counters_is_active ON counters (is_active);
CREATE INDEX idx_counters_location_id ON counters (location_id);

CREATE TRIGGER set_updated_at_counters
    BEFORE UPDATE ON counters
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- =====================================================================
-- 3. ROLES (6 Final Roles)
-- =====================================================================

CREATE TABLE roles (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code            VARCHAR(30) NOT NULL,
    name            VARCHAR(100) NOT NULL,
    description     TEXT,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_roles_code ON roles (code);

CREATE TRIGGER set_updated_at_roles
    BEFORE UPDATE ON roles
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

INSERT INTO roles (code, name, description) VALUES
    ('PDC_STAFF',       'PDC Staff',       'Membuat order, manual backorder, box return, retur material, komplain inventory, & usage stok PDC'),
    ('SUPERVISOR',      'Supervisor',      'Approve/reject order (dengan opsi adjust qty pra-approve), resolve retur material & komplain inventory'),
    ('WAREHOUSE_STAFF', 'Warehouse Staff', 'Memproses order, packing box, membuat & mengelola Delivery Trip, verifikasi retur box/material, & stok Warehouse'),
    ('DRIVER',          'Driver',          'Menjalankan Delivery Trip, update stop berurutan, serta pickup box return & material return di PDC'),
    ('CHECKER',         'Checker',         'QC fisik di Warehouse (PROCESSING -> READY_TO_SHIP) atau di PDC (Receiving DELIVERY -> DELIVERED/PARTIAL)'),
    ('SUPER_ADMIN',     'Super Admin',     'Mengelola master data, approve registrasi user baru, membaca audit_logs, & supervisi penuh');

-- =====================================================================
-- 4. USERS & USER_COUNTERS
-- =====================================================================

CREATE TABLE users (
    id              UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    role_id         UUID REFERENCES roles(id),
    username        VARCHAR(50)  NOT NULL,
    email           VARCHAR(150) NOT NULL,
    avatar_url      TEXT,
    full_name       VARCHAR(150) NOT NULL,
    phone_number    VARCHAR(30),
    is_active       BOOLEAN NOT NULL DEFAULT FALSE,
    approved_by     UUID REFERENCES users(id),
    approved_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at      TIMESTAMPTZ,
    CONSTRAINT chk_users_active_requires_role CHECK (NOT is_active OR role_id IS NOT NULL)
);

CREATE UNIQUE INDEX uq_users_username_active ON users (username) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX uq_users_email_active ON users (email) WHERE deleted_at IS NULL;
CREATE INDEX idx_users_role_id ON users (role_id);
CREATE INDEX idx_users_is_active ON users (is_active) WHERE deleted_at IS NULL;
CREATE INDEX idx_users_approved_by ON users (approved_by);

CREATE TRIGGER set_updated_at_users
    BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE TABLE user_counters (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    counter_id  UUID NOT NULL REFERENCES counters(id) ON DELETE CASCADE,
    is_primary  BOOLEAN NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_user_counters ON user_counters (user_id, counter_id);
CREATE UNIQUE INDEX uq_user_counters_primary ON user_counters (user_id) WHERE is_primary = TRUE;
CREATE INDEX idx_user_counters_counter_id ON user_counters (counter_id);

-- Validasi kompatibilitas role saat role_id pada users diubah
CREATE FUNCTION trg_validate_role_change_counter_compatibility()
RETURNS TRIGGER AS $$
DECLARE
    v_new_role_code VARCHAR(30);
    v_invalid_count INTEGER;
    v_distinct_types INTEGER;
BEGIN
    IF NEW.role_id IS DISTINCT FROM OLD.role_id THEN
        IF NEW.role_id IS NULL THEN
            SELECT count(*) INTO v_invalid_count FROM user_counters WHERE user_id = NEW.id;
            IF v_invalid_count > 0 THEN
                RAISE EXCEPTION 'User masih punya assignment Counter; lepas dulu sebelum melepas role';
            END IF;
            RETURN NEW;
        END IF;

        SELECT code INTO v_new_role_code FROM roles WHERE id = NEW.role_id;

        SELECT count(*) INTO v_invalid_count
        FROM user_counters uc
        JOIN counters c ON c.id = uc.counter_id
        WHERE uc.user_id = NEW.id
          AND (
              (v_new_role_code IN ('SUPERVISOR', 'WAREHOUSE_STAFF', 'DRIVER') AND c.type <> 'WAREHOUSE')
              OR (v_new_role_code = 'PDC_STAFF' AND c.type <> 'PDC')
          );

        IF v_invalid_count > 0 THEN
            RAISE EXCEPTION
                'User ini masih punya % assignment Counter yang tidak cocok dengan role baru (%); lepas assignment di user_counters dulu',
                v_invalid_count, v_new_role_code;
        END IF;

        IF v_new_role_code = 'CHECKER' THEN
            SELECT count(DISTINCT c.type) INTO v_distinct_types
            FROM user_counters uc
            JOIN counters c ON c.id = uc.counter_id
            WHERE uc.user_id = NEW.id;

            IF v_distinct_types > 1 THEN
                RAISE EXCEPTION 'Role CHECKER tidak boleh memiliki assignment WAREHOUSE dan PDC sekaligus';
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_role_change_counter_compatibility
    BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION trg_validate_role_change_counter_compatibility();

CREATE FUNCTION trg_validate_user_counter_role()
RETURNS TRIGGER AS $$
DECLARE
    v_counter_type counter_type;
    v_role_code    VARCHAR(30);
    v_other_type   BOOLEAN;
BEGIN
    SELECT type INTO v_counter_type FROM counters WHERE id = NEW.counter_id;
    SELECT r.code INTO v_role_code
    FROM users u
    LEFT JOIN roles r ON r.id = u.role_id
    WHERE u.id = NEW.user_id;

    IF v_role_code IS NULL THEN
        RAISE EXCEPTION 'User belum memiliki role, tidak dapat di-assign ke Counter';
    END IF;

    IF v_role_code IN ('SUPERVISOR', 'WAREHOUSE_STAFF', 'DRIVER')
       AND v_counter_type <> 'WAREHOUSE' THEN
        RAISE EXCEPTION 'Role % hanya boleh berada di Counter bertipe WAREHOUSE', v_role_code;
    END IF;

    IF v_role_code = 'PDC_STAFF' AND v_counter_type <> 'PDC' THEN
        RAISE EXCEPTION 'Role PDC_STAFF hanya boleh berada di Counter bertipe PDC';
    END IF;

    IF v_role_code = 'CHECKER' THEN
        SELECT EXISTS (
            SELECT 1
            FROM user_counters uc
            JOIN counters c ON c.id = uc.counter_id
            WHERE uc.user_id = NEW.user_id
              AND uc.id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid)
              AND c.type <> v_counter_type
        ) INTO v_other_type;

        IF v_other_type THEN
            RAISE EXCEPTION 'Role CHECKER hanya boleh di-assign ke WAREHOUSE saja atau PDC saja (tidak boleh dicampur)';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_user_counter_role
    BEFORE INSERT OR UPDATE ON user_counters
    FOR EACH ROW EXECUTE FUNCTION trg_validate_user_counter_role();

-- =====================================================================
-- 5. MASTER BARANG - FILM (Vehicle, Package, Position)
-- =====================================================================

CREATE TABLE vehicles (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code        VARCHAR(30) NOT NULL,
    name        VARCHAR(100) NOT NULL,
    img_url     TEXT,
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at  TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_vehicles_code_active ON vehicles (code) WHERE deleted_at IS NULL;

CREATE TRIGGER set_updated_at_vehicles
    BEFORE UPDATE ON vehicles
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE TABLE packages (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    counter_id  UUID NOT NULL REFERENCES counters(id),
    vehicle_id  UUID NOT NULL REFERENCES vehicles(id),
    name        VARCHAR(100) NOT NULL,
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at  TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_packages_counter_vehicle_active
    ON packages (counter_id, vehicle_id) WHERE deleted_at IS NULL;

CREATE INDEX idx_packages_counter_id ON packages (counter_id);
CREATE INDEX idx_packages_vehicle_id ON packages (vehicle_id);

CREATE TRIGGER set_updated_at_packages
    BEFORE UPDATE ON packages
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE FUNCTION trg_validate_package_parents_active()
RETURNS TRIGGER AS $$
DECLARE
    v_counter_deleted TIMESTAMPTZ;
    v_vehicle_deleted TIMESTAMPTZ;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT deleted_at INTO v_counter_deleted FROM counters WHERE id = NEW.counter_id;
    SELECT deleted_at INTO v_vehicle_deleted FROM vehicles WHERE id = NEW.vehicle_id;

    IF v_counter_deleted IS NOT NULL THEN
        RAISE EXCEPTION 'Counter ini sudah non-aktif (soft-deleted), tidak bisa dipakai untuk Package';
    END IF;
    IF v_vehicle_deleted IS NOT NULL THEN
        RAISE EXCEPTION 'Vehicle ini sudah non-aktif (soft-deleted), tidak bisa dipakai untuk Package';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_package_parents_active
    BEFORE INSERT OR UPDATE ON packages
    FOR EACH ROW EXECUTE FUNCTION trg_validate_package_parents_active();

CREATE TABLE film_products (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    brand       VARCHAR(50)  NOT NULL,
    type_code   VARCHAR(30)  NOT NULL,
    name        VARCHAR(100),
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at  TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_film_products_brand_type_active
    ON film_products (brand, type_code) WHERE deleted_at IS NULL;
CREATE INDEX idx_film_products_is_active ON film_products (is_active);

CREATE TRIGGER set_updated_at_film_products
    BEFORE UPDATE ON film_products
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE TABLE package_positions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    package_id          UUID NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
    position_name       VARCHAR(100) NOT NULL,
    quantity_per_unit   INTEGER NOT NULL DEFAULT 1 CHECK (quantity_per_unit > 0),
    film_product_id     UUID NOT NULL REFERENCES film_products(id),
    sort_order          INTEGER NOT NULL DEFAULT 0,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at          TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_package_positions_name_active
    ON package_positions (package_id, position_name) WHERE deleted_at IS NULL;
CREATE INDEX idx_package_positions_package_id ON package_positions (package_id);
CREATE INDEX idx_package_positions_film_product_id ON package_positions (film_product_id);

CREATE TRIGGER set_updated_at_package_positions
    BEFORE UPDATE ON package_positions
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- Tidak memblokir soft-delete cascade saat Package parent di-soft-delete
CREATE FUNCTION trg_validate_package_position_parents_active()
RETURNS TRIGGER AS $$
DECLARE
    v_package_deleted TIMESTAMPTZ;
    v_film_deleted    TIMESTAMPTZ;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT deleted_at INTO v_package_deleted FROM packages WHERE id = NEW.package_id;
    SELECT deleted_at INTO v_film_deleted FROM film_products WHERE id = NEW.film_product_id;

    IF v_package_deleted IS NOT NULL THEN
        RAISE EXCEPTION 'Package ini sudah non-aktif (soft-deleted), tidak bisa ditambah/diubah Position';
    END IF;
    IF v_film_deleted IS NOT NULL THEN
        RAISE EXCEPTION 'Film Product ini sudah non-aktif (soft-deleted), tidak bisa dipakai untuk Position';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_package_position_parents_active
    BEFORE INSERT OR UPDATE ON package_positions
    FOR EACH ROW EXECUTE FUNCTION trg_validate_package_position_parents_active();

-- =====================================================================
-- 6. MASTER BARANG - INVENTORY & STOK MULTI-COUNTER (tanpa harga)
-- =====================================================================

CREATE TABLE inventory_items (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name        VARCHAR(150) NOT NULL,
    unit        VARCHAR(30)  NOT NULL,
    img_url     TEXT,
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at  TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_inventory_items_name_active
    ON inventory_items (name) WHERE deleted_at IS NULL;

CREATE TRIGGER set_updated_at_inventory_items
    BEFORE UPDATE ON inventory_items
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE TABLE counter_inventory_stocks (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    counter_id          UUID NOT NULL REFERENCES counters(id),
    inventory_item_id   UUID NOT NULL REFERENCES inventory_items(id),
    stock_quantity      NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (counter_id, inventory_item_id)
);

CREATE INDEX idx_counter_inv_stocks_item ON counter_inventory_stocks (inventory_item_id);

CREATE TRIGGER set_updated_at_counter_inventory_stocks
    BEFORE UPDATE ON counter_inventory_stocks
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- =====================================================================
-- 7. ORDER
-- =====================================================================

CREATE TABLE orders (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_number    VARCHAR(40) NOT NULL,
    counter_id      UUID NOT NULL REFERENCES counters(id),
    requester_id    UUID NOT NULL REFERENCES users(id),
    order_type      order_type NOT NULL DEFAULT 'REGULAR',
    status          order_status NOT NULL DEFAULT 'PENDING',
    notes           TEXT,
    parent_order_id UUID REFERENCES orders(id),
    approved_by     UUID REFERENCES users(id),
    approved_at     TIMESTAMPTZ,
    rejected_by     UUID REFERENCES users(id),
    rejected_at     TIMESTAMPTZ,
    reject_reason   TEXT,
    processed_by    UUID REFERENCES users(id),
    processed_at    TIMESTAMPTZ,
    verified_by     UUID REFERENCES users(id),
    verified_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at      TIMESTAMPTZ,
    CONSTRAINT chk_orders_approved_fields
        CHECK (status IN ('PENDING', 'REJECTED') OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)),
    CONSTRAINT chk_orders_rejected_fields
        CHECK (status <> 'REJECTED' OR (rejected_by IS NOT NULL AND rejected_at IS NOT NULL AND reject_reason IS NOT NULL))
);

CREATE UNIQUE INDEX uq_orders_order_number ON orders (order_number);
CREATE UNIQUE INDEX uq_orders_single_backorder
    ON orders (parent_order_id) WHERE order_type = 'BACKORDER' AND deleted_at IS NULL;
CREATE INDEX idx_orders_counter_id ON orders (counter_id);
CREATE INDEX idx_orders_status ON orders (status);
CREATE INDEX idx_orders_order_type ON orders (order_type);
CREATE INDEX idx_orders_requester_id ON orders (requester_id);
CREATE INDEX idx_orders_parent_order_id ON orders (parent_order_id);
CREATE INDEX idx_orders_processed_by ON orders (processed_by);
CREATE INDEX idx_orders_verified_by ON orders (verified_by);
CREATE INDEX idx_orders_approved_by ON orders (approved_by);
CREATE INDEX idx_orders_rejected_by ON orders (rejected_by);
CREATE INDEX idx_orders_created_at ON orders (created_at);
CREATE INDEX IF NOT EXISTS idx_orders_counter_created_active
    ON orders(counter_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_orders_status_created_active
    ON orders(status, created_at DESC) WHERE deleted_at IS NULL;

CREATE TRIGGER set_updated_at_orders
    BEFORE UPDATE ON orders
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE FUNCTION trg_protect_approved_orders()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL AND OLD.status <> 'PENDING' THEN
        RAISE EXCEPTION 'Order hanya boleh dihapus selama status masih PENDING';
    END IF;

    IF OLD.status NOT IN ('PENDING') THEN
        IF NEW.counter_id <> OLD.counter_id
           OR NEW.requester_id <> OLD.requester_id
           OR NEW.order_number <> OLD.order_number
           OR NEW.order_type <> OLD.order_type THEN
            RAISE EXCEPTION 'Data inti Order tidak boleh diubah setelah Approve';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER protect_approved_orders
    BEFORE UPDATE ON orders
    FOR EACH ROW EXECUTE FUNCTION trg_protect_approved_orders();

CREATE FUNCTION trg_validate_order_status_transition()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status = OLD.status THEN
        RETURN NEW;
    END IF;

    IF NOT (
        (OLD.status = 'PENDING' AND NEW.status IN ('APPROVED', 'REJECTED'))
        OR (OLD.status = 'APPROVED' AND NEW.status = 'PROCESSING')
        OR (OLD.status = 'PROCESSING' AND NEW.status = 'READY_TO_SHIP')
        OR (OLD.status = 'READY_TO_SHIP' AND NEW.status = 'SCHEDULED')
        OR (OLD.status = 'SCHEDULED' AND NEW.status IN ('READY_TO_SHIP', 'DELIVERY'))
        OR (OLD.status = 'DELIVERY' AND NEW.status IN ('DELIVERED', 'PARTIAL_DELIVERED'))
    ) THEN
        RAISE EXCEPTION 'Transisi status Order dari % ke % tidak diperbolehkan', OLD.status, NEW.status;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_order_status_transition
    BEFORE UPDATE ON orders
    FOR EACH ROW EXECUTE FUNCTION trg_validate_order_status_transition();

CREATE FUNCTION trg_validate_order_counter_is_pdc()
RETURNS TRIGGER AS $$
DECLARE
    v_type counter_type;
BEGIN
    SELECT type INTO v_type FROM counters WHERE id = NEW.counter_id;
    IF v_type <> 'PDC' THEN
        RAISE EXCEPTION 'Order hanya boleh dibuat untuk Counter bertipe PDC';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_order_counter_is_pdc
    BEFORE INSERT OR UPDATE ON orders
    FOR EACH ROW EXECUTE FUNCTION trg_validate_order_counter_is_pdc();

CREATE FUNCTION trg_validate_order_counter_active()
RETURNS TRIGGER AS $$
DECLARE
    v_counter_deleted TIMESTAMPTZ;
BEGIN
    SELECT deleted_at INTO v_counter_deleted FROM counters WHERE id = NEW.counter_id;
    IF v_counter_deleted IS NOT NULL THEN
        RAISE EXCEPTION 'Counter ini sudah non-aktif (soft-deleted), tidak bisa membuat Order baru';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_order_counter_active
    BEFORE INSERT ON orders
    FOR EACH ROW EXECUTE FUNCTION trg_validate_order_counter_active();

CREATE FUNCTION trg_validate_requester_counter_access()
RETURNS TRIGGER AS $$
DECLARE
    v_role_code VARCHAR(30);
BEGIN
    SELECT r.code INTO v_role_code
    FROM users u
    LEFT JOIN roles r ON r.id = u.role_id
    WHERE u.id = NEW.requester_id;

    IF v_role_code = 'SUPER_ADMIN' THEN
        RETURN NEW;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM user_counters
        WHERE user_id = NEW.requester_id AND counter_id = NEW.counter_id
    ) THEN
        RAISE EXCEPTION 'Requester tidak terdaftar di Counter tujuan order ini';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_requester_counter_access
    BEFORE INSERT ON orders
    FOR EACH ROW EXECUTE FUNCTION trg_validate_requester_counter_access();

-- 7a. Order - Film

CREATE TABLE order_film_requests (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id        UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    package_id      UUID NOT NULL REFERENCES packages(id),
    unit_quantity   INTEGER NOT NULL CHECK (unit_quantity > 0),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_order_film_requests_order_id ON order_film_requests (order_id);
CREATE INDEX idx_order_film_requests_package_id ON order_film_requests (package_id);

CREATE TRIGGER set_updated_at_order_film_requests
    BEFORE UPDATE ON order_film_requests
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE FUNCTION trg_validate_order_film_request_package_counter()
RETURNS TRIGGER AS $$
DECLARE
    v_order_counter_id   UUID;
    v_package_counter_id UUID;
BEGIN
    SELECT counter_id INTO v_order_counter_id FROM orders WHERE id = NEW.order_id;
    SELECT counter_id INTO v_package_counter_id FROM packages WHERE id = NEW.package_id;

    IF v_order_counter_id IS DISTINCT FROM v_package_counter_id THEN
        RAISE EXCEPTION
            'Package ini milik Counter lain, tidak boleh dipakai untuk Order Counter %',
            v_order_counter_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_order_film_request_package_counter
    BEFORE INSERT OR UPDATE ON order_film_requests
    FOR EACH ROW EXECUTE FUNCTION trg_validate_order_film_request_package_counter();

CREATE FUNCTION trg_validate_order_film_request_package_active()
RETURNS TRIGGER AS $$
DECLARE
    v_package_deleted TIMESTAMPTZ;
BEGIN
    SELECT deleted_at INTO v_package_deleted FROM packages WHERE id = NEW.package_id;
    IF v_package_deleted IS NOT NULL THEN
        RAISE EXCEPTION 'Package ini sudah non-aktif (soft-deleted), tidak bisa dipakai untuk Order baru';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_order_film_request_package_active
    BEFORE INSERT OR UPDATE ON order_film_requests
    FOR EACH ROW EXECUTE FUNCTION trg_validate_order_film_request_package_active();

CREATE FUNCTION trg_protect_order_film_requests()
RETURNS TRIGGER AS $$
DECLARE
    v_order_status order_status;
BEGIN
    SELECT status INTO v_order_status
    FROM orders WHERE id = COALESCE(NEW.order_id, OLD.order_id);

    IF v_order_status IS DISTINCT FROM 'PENDING' THEN
        RAISE EXCEPTION
            'Order Film Request tidak boleh diubah/dihapus setelah Order berstatus %',
            v_order_status;
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER protect_order_film_requests_after_approval
    BEFORE UPDATE OR DELETE ON order_film_requests
    FOR EACH ROW EXECUTE FUNCTION trg_protect_order_film_requests();

CREATE TABLE order_film_details (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_film_request_id   UUID NOT NULL REFERENCES order_film_requests(id) ON DELETE CASCADE,
    package_position_id     UUID NOT NULL REFERENCES package_positions(id),
    requested_quantity      INTEGER NOT NULL CHECK (requested_quantity > 0),
    total_quantity          INTEGER NOT NULL CHECK (total_quantity > 0),
    adjustment_notes        TEXT,
    film_product_id         UUID NOT NULL REFERENCES film_products(id),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_order_film_details_request_id ON order_film_details (order_film_request_id);
CREATE INDEX idx_order_film_details_position_id ON order_film_details (package_position_id);
CREATE INDEX idx_order_film_details_film_product_id ON order_film_details (film_product_id);

CREATE FUNCTION trg_compute_order_film_detail_quantity()
RETURNS TRIGGER AS $$
DECLARE
    v_unit_quantity     INTEGER;
    v_quantity_per_unit INTEGER;
    v_film_product_id   UUID;
BEGIN
    SELECT unit_quantity INTO v_unit_quantity
    FROM order_film_requests WHERE id = NEW.order_film_request_id;

    SELECT quantity_per_unit, film_product_id
    INTO v_quantity_per_unit, v_film_product_id
    FROM package_positions WHERE id = NEW.package_position_id;

    IF NEW.total_quantity IS NULL OR NEW.total_quantity <= 0 THEN
        NEW.total_quantity := v_unit_quantity * v_quantity_per_unit;
    END IF;
    IF NEW.requested_quantity IS NULL OR NEW.requested_quantity <= 0 THEN
        NEW.requested_quantity := NEW.total_quantity;
    END IF;
    NEW.film_product_id := v_film_product_id;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER compute_order_film_detail_quantity
    BEFORE INSERT ON order_film_details
    FOR EACH ROW EXECUTE FUNCTION trg_compute_order_film_detail_quantity();

CREATE FUNCTION trg_protect_order_film_details()
RETURNS TRIGGER AS $$
DECLARE
    v_order_status order_status;
BEGIN
    SELECT o.status INTO v_order_status
    FROM order_film_requests ofr
    JOIN orders o ON o.id = ofr.order_id
    WHERE ofr.id = COALESCE(NEW.order_film_request_id, OLD.order_film_request_id);

    IF v_order_status IS DISTINCT FROM 'PENDING' THEN
        RAISE EXCEPTION
            'Order Film Detail tidak boleh diubah/dihapus setelah Order berstatus %',
            v_order_status;
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER protect_order_film_details_after_approval
    BEFORE UPDATE OR DELETE ON order_film_details
    FOR EACH ROW EXECUTE FUNCTION trg_protect_order_film_details();

CREATE FUNCTION trg_sync_order_film_details_quantity()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.unit_quantity IS DISTINCT FROM OLD.unit_quantity THEN
        UPDATE order_film_details ofd
        SET total_quantity = NEW.unit_quantity * pp.quantity_per_unit,
            requested_quantity = NEW.unit_quantity * pp.quantity_per_unit
        FROM package_positions pp
        WHERE ofd.package_position_id = pp.id
          AND ofd.order_film_request_id = NEW.id
          AND ofd.total_quantity = OLD.unit_quantity * pp.quantity_per_unit;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER sync_order_film_details_quantity
    AFTER UPDATE ON order_film_requests
    FOR EACH ROW EXECUTE FUNCTION trg_sync_order_film_details_quantity();

-- 7b. Order - Inventory

CREATE TABLE order_inventory_details (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id            UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    inventory_item_id   UUID NOT NULL REFERENCES inventory_items(id),
    requested_quantity  NUMERIC(12, 2) NOT NULL CHECK (requested_quantity > 0),
    quantity            NUMERIC(12, 2) NOT NULL CHECK (quantity > 0),
    adjustment_notes    TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_order_inventory_details_order_id ON order_inventory_details (order_id);
CREATE INDEX idx_order_inventory_details_item_id ON order_inventory_details (inventory_item_id);

CREATE TRIGGER set_updated_at_order_inventory_details
    BEFORE UPDATE ON order_inventory_details
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE FUNCTION trg_set_requested_quantity_inventory()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.requested_quantity IS NULL OR NEW.requested_quantity <= 0 THEN
        NEW.requested_quantity := NEW.quantity;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER set_requested_quantity_inventory
    BEFORE INSERT ON order_inventory_details
    FOR EACH ROW EXECUTE FUNCTION trg_set_requested_quantity_inventory();

CREATE FUNCTION trg_protect_order_inventory_details()
RETURNS TRIGGER AS $$
DECLARE
    v_order_status order_status;
BEGIN
    SELECT status INTO v_order_status
    FROM orders WHERE id = COALESCE(NEW.order_id, OLD.order_id);

    IF v_order_status IS NULL OR v_order_status NOT IN ('PENDING', 'APPROVED', 'PROCESSING') THEN
        RAISE EXCEPTION
            'Order Inventory Detail tidak boleh diubah/dihapus setelah Order berstatus %',
            v_order_status;
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE TRIGGER protect_order_inventory_details_after_approval
    BEFORE INSERT OR UPDATE OR DELETE ON order_inventory_details
    FOR EACH ROW EXECUTE FUNCTION trg_protect_order_inventory_details();

-- =====================================================================
-- 8. CONTAINER BOX
-- =====================================================================

CREATE TABLE container_boxes (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    box_code            VARCHAR(30) NOT NULL,
    status              box_status NOT NULL DEFAULT 'AVAILABLE',
    current_counter_id  UUID REFERENCES counters(id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at          TIMESTAMPTZ,
    CONSTRAINT chk_container_boxes_status_counter
        CHECK (status <> 'AVAILABLE' OR current_counter_id IS NOT NULL)
);

CREATE UNIQUE INDEX uq_container_boxes_code_active
    ON container_boxes (box_code) WHERE deleted_at IS NULL;
CREATE INDEX idx_container_boxes_status ON container_boxes (status);
CREATE INDEX idx_container_boxes_current_counter ON container_boxes (current_counter_id);

CREATE TRIGGER set_updated_at_container_boxes
    BEFORE UPDATE ON container_boxes
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE FUNCTION trg_validate_container_box_counter_active()
RETURNS TRIGGER AS $$
DECLARE
    v_counter_deleted TIMESTAMPTZ;
BEGIN
    IF NEW.current_counter_id IS NOT NULL THEN
        SELECT deleted_at INTO v_counter_deleted FROM counters WHERE id = NEW.current_counter_id;
        IF v_counter_deleted IS NOT NULL THEN
            RAISE EXCEPTION 'Counter ini sudah non-aktif (soft-deleted), tidak bisa jadi lokasi Container Box';
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_container_box_counter_active
    BEFORE INSERT OR UPDATE ON container_boxes
    FOR EACH ROW EXECUTE FUNCTION trg_validate_container_box_counter_active();

-- =====================================================================
-- 9. DRIVER SCHEDULING (Delivery Trip & Fleet)
-- =====================================================================

CREATE TABLE fleet_vehicles (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    plate_number         VARCHAR(20) NOT NULL,
    vehicle_type         VARCHAR(50) NOT NULL,
    capacity_description VARCHAR(100),
    is_active            BOOLEAN NOT NULL DEFAULT TRUE,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at           TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_fleet_vehicles_plate_active
    ON fleet_vehicles (plate_number) WHERE deleted_at IS NULL;
CREATE INDEX idx_fleet_vehicles_is_active ON fleet_vehicles (is_active);

CREATE TRIGGER set_updated_at_fleet_vehicles
    BEFORE UPDATE ON fleet_vehicles
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE TABLE delivery_trips (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    driver_id           UUID NOT NULL REFERENCES users(id),
    dispatcher_id       UUID NOT NULL REFERENCES users(id),
    fleet_vehicle_id    UUID NOT NULL REFERENCES fleet_vehicles(id),
    trip_date           DATE NOT NULL,
    estimated_departure TIMESTAMPTZ,
    status              trip_status NOT NULL DEFAULT 'PLANNED',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at          TIMESTAMPTZ
);

CREATE INDEX idx_delivery_trips_driver_id ON delivery_trips (driver_id);
CREATE INDEX idx_delivery_trips_dispatcher_id ON delivery_trips (dispatcher_id);
CREATE INDEX idx_delivery_trips_fleet_vehicle_id ON delivery_trips (fleet_vehicle_id);
CREATE INDEX idx_delivery_trips_trip_date ON delivery_trips (trip_date);
CREATE INDEX idx_delivery_trips_estimated_departure ON delivery_trips (estimated_departure);
CREATE INDEX idx_delivery_trips_status ON delivery_trips (status);

CREATE TRIGGER set_updated_at_delivery_trips
    BEFORE UPDATE ON delivery_trips
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE FUNCTION trg_protect_fleet_vehicle_active_trip()
RETURNS TRIGGER AS $$
BEGIN
    IF (NEW.is_active = FALSE AND OLD.is_active = TRUE)
       OR (NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL) THEN
        IF EXISTS (
            SELECT 1 FROM delivery_trips
            WHERE fleet_vehicle_id = NEW.id
              AND status IN ('PLANNED', 'ONGOING')
              AND deleted_at IS NULL
        ) THEN
            RAISE EXCEPTION 'Armada sedang terikat pada Delivery Trip aktif (PLANNED/ONGOING), tidak dapat dinonaktifkan atau dihapus';
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER protect_fleet_vehicle_active_trip
    BEFORE UPDATE ON fleet_vehicles
    FOR EACH ROW EXECUTE FUNCTION trg_protect_fleet_vehicle_active_trip();

-- =====================================================================
-- 9a. BOX USAGES & CONTENTS (Packing)
-- =====================================================================

CREATE TABLE order_box_usages (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id            UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    container_box_id    UUID NOT NULL REFERENCES container_boxes(id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_order_box_usages ON order_box_usages (order_id, container_box_id);
CREATE INDEX idx_order_box_usages_box_id ON order_box_usages (container_box_id);

CREATE TABLE order_box_contents (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_box_usage_id      UUID NOT NULL REFERENCES order_box_usages(id) ON DELETE CASCADE,
    order_film_detail_id    UUID NOT NULL REFERENCES order_film_details(id),
    quantity                INTEGER NOT NULL CHECK (quantity > 0),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_order_box_contents
    ON order_box_contents (order_box_usage_id, order_film_detail_id);
CREATE INDEX idx_order_box_contents_detail_id ON order_box_contents (order_film_detail_id);

CREATE TRIGGER set_updated_at_order_box_contents
    BEFORE UPDATE ON order_box_contents
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE FUNCTION trg_validate_box_content_order_match()
RETURNS TRIGGER AS $$
DECLARE
    v_usage_order_id  UUID;
    v_detail_order_id UUID;
BEGIN
    SELECT order_id INTO v_usage_order_id
    FROM order_box_usages WHERE id = NEW.order_box_usage_id;

    SELECT ofr.order_id INTO v_detail_order_id
    FROM order_film_details ofd
    JOIN order_film_requests ofr ON ofr.id = ofd.order_film_request_id
    WHERE ofd.id = NEW.order_film_detail_id;

    IF v_usage_order_id IS DISTINCT FROM v_detail_order_id THEN
        RAISE EXCEPTION 'Item film ini bukan milik Order yang sama dengan Box usage tujuan';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_box_content_order_match
    BEFORE INSERT OR UPDATE ON order_box_contents
    FOR EACH ROW EXECUTE FUNCTION trg_validate_box_content_order_match();

CREATE FUNCTION trg_validate_box_content_quantity()
RETURNS TRIGGER AS $$
DECLARE
    v_max_quantity  INTEGER;
    v_allocated_sum INTEGER;
BEGIN
    SELECT total_quantity INTO v_max_quantity
    FROM order_film_details WHERE id = NEW.order_film_detail_id;

    SELECT COALESCE(SUM(quantity), 0) INTO v_allocated_sum
    FROM order_box_contents
    WHERE order_film_detail_id = NEW.order_film_detail_id
      AND id <> NEW.id;

    IF (v_allocated_sum + NEW.quantity) > v_max_quantity THEN
        RAISE EXCEPTION
            'Total quantity di semua Box (%) melebihi total_quantity Order Film Detail (%)',
            (v_allocated_sum + NEW.quantity), v_max_quantity;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_box_content_quantity
    BEFORE INSERT OR UPDATE ON order_box_contents
    FOR EACH ROW EXECUTE FUNCTION trg_validate_box_content_quantity();

-- =====================================================================
-- 9b. ORDER_BOX_RETURNS (Independen dari Order, mendukung Cancel & Batch)
-- =====================================================================

CREATE TABLE order_box_returns (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    counter_id          UUID NOT NULL REFERENCES counters(id),
    container_box_id    UUID NOT NULL REFERENCES container_boxes(id),
    order_id            UUID REFERENCES orders(id) ON DELETE SET NULL,
    registered_by       UUID REFERENCES users(id),
    returned_at         TIMESTAMPTZ,
    cancelled_by        UUID REFERENCES users(id),
    cancelled_at        TIMESTAMPTZ,
    status              box_return_status GENERATED ALWAYS AS (
                            CASE
                                WHEN returned_at IS NOT NULL THEN 'RETURNED'::box_return_status
                                WHEN cancelled_at IS NOT NULL THEN 'CANCELLED'::box_return_status
                                ELSE 'PENDING'::box_return_status
                            END
                        ) STORED,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_order_box_returns_pending_box
    ON order_box_returns (container_box_id) WHERE returned_at IS NULL AND cancelled_at IS NULL;
CREATE INDEX idx_order_box_returns_counter_id ON order_box_returns (counter_id);
CREATE INDEX idx_order_box_returns_box_id ON order_box_returns (container_box_id);
CREATE INDEX idx_order_box_returns_order_id ON order_box_returns (order_id);
CREATE INDEX idx_order_box_returns_registered_by ON order_box_returns (registered_by);
CREATE INDEX idx_order_box_returns_cancelled_by ON order_box_returns (cancelled_by);
CREATE INDEX idx_order_box_returns_status ON order_box_returns (status);

CREATE TRIGGER set_updated_at_order_box_returns
    BEFORE UPDATE ON order_box_returns
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- =====================================================================
-- 9c. RECEIVING & MATERIAL RETURNS (Header dulu agar bisa direferensikan box movement)
-- =====================================================================

CREATE TABLE order_receivings (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id        UUID NOT NULL REFERENCES orders(id),
    receiver_id     UUID NOT NULL REFERENCES users(id),
    status          receiving_status NOT NULL,
    notes           TEXT,
    received_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_order_receivings_order_id ON order_receivings (order_id);
CREATE INDEX idx_order_receivings_receiver_id ON order_receivings (receiver_id);

CREATE TABLE material_returns (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    return_number   VARCHAR(40) NOT NULL,
    counter_id      UUID NOT NULL REFERENCES counters(id),
    requested_by    UUID NOT NULL REFERENCES users(id),
    status          return_status NOT NULL DEFAULT 'PENDING',
    notes           TEXT,
    confirmed_by    UUID REFERENCES users(id),
    confirmed_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_material_returns_return_number ON material_returns (return_number);
CREATE INDEX idx_material_returns_counter_id ON material_returns (counter_id);
CREATE INDEX idx_material_returns_status ON material_returns (status);
CREATE INDEX idx_material_returns_requested_by ON material_returns (requested_by);
CREATE INDEX idx_material_returns_confirmed_by ON material_returns (confirmed_by);

CREATE TRIGGER set_updated_at_material_returns
    BEFORE UPDATE ON material_returns
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- =====================================================================
-- 9d. CONTAINER_BOX_MOVEMENTS & HELPER
-- =====================================================================

CREATE TABLE container_box_movements (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    container_box_id    UUID NOT NULL REFERENCES container_boxes(id),
    order_id            UUID REFERENCES orders(id),
    trip_id             UUID REFERENCES delivery_trips(id),
    material_return_id  UUID REFERENCES material_returns(id),
    from_status         box_status,
    to_status           box_status NOT NULL,
    from_counter_id     UUID REFERENCES counters(id),
    to_counter_id       UUID REFERENCES counters(id),
    moved_by            UUID REFERENCES users(id),
    moved_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    notes               TEXT
);

CREATE INDEX idx_box_movements_box_id ON container_box_movements (container_box_id);
CREATE INDEX idx_box_movements_order_id ON container_box_movements (order_id);
CREATE INDEX idx_box_movements_trip_id ON container_box_movements (trip_id);
CREATE INDEX idx_box_movements_material_return_id ON container_box_movements (material_return_id);
CREATE INDEX idx_box_movements_from_counter_id ON container_box_movements (from_counter_id);
CREATE INDEX idx_box_movements_to_counter_id ON container_box_movements (to_counter_id);
CREATE INDEX idx_box_movements_moved_by ON container_box_movements (moved_by);
CREATE INDEX idx_box_movements_moved_at ON container_box_movements (moved_at);

CREATE FUNCTION fn_record_box_movement(
    p_box_id              UUID,
    p_from_status         box_status,
    p_to_status           box_status,
    p_from_counter_id     UUID,
    p_to_counter_id       UUID,
    p_order_id            UUID DEFAULT NULL,
    p_trip_id             UUID DEFAULT NULL,
    p_notes               TEXT DEFAULT NULL,
    p_material_return_id  UUID DEFAULT NULL
) RETURNS VOID AS $$
DECLARE
    v_user_id UUID;
BEGIN
    BEGIN
        v_user_id := NULLIF(current_setting('app.current_user_id', true), '')::UUID;
    EXCEPTION WHEN OTHERS THEN
        v_user_id := NULL;
    END;

    INSERT INTO container_box_movements (
        container_box_id, order_id, trip_id, material_return_id,
        from_status, to_status, from_counter_id, to_counter_id,
        moved_by, notes
    ) VALUES (
        p_box_id, p_order_id, p_trip_id, p_material_return_id,
        p_from_status, p_to_status, p_from_counter_id, p_to_counter_id,
        v_user_id, p_notes
    );
END;
$$ LANGUAGE plpgsql;

-- =====================================================================
-- 9e. TRIP STOPS, STOP ORDERS, & STOP BOX PICKUPS
-- =====================================================================

CREATE TABLE trip_stops (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id         UUID NOT NULL REFERENCES delivery_trips(id) ON DELETE CASCADE,
    location_id     UUID NOT NULL REFERENCES delivery_locations(id),
    sequence_number INTEGER NOT NULL CHECK (sequence_number > 0),
    started_at      TIMESTAMPTZ,
    arrived_at      TIMESTAMPTZ,
    completed_at    TIMESTAMPTZ,
    cancelled_at    TIMESTAMPTZ,
    status          trip_stop_status GENERATED ALWAYS AS (
                        CASE
                            WHEN cancelled_at IS NOT NULL THEN 'CANCELLED'::trip_stop_status
                            WHEN completed_at IS NOT NULL THEN 'COMPLETED'::trip_stop_status
                            WHEN arrived_at IS NOT NULL THEN 'ARRIVED'::trip_stop_status
                            WHEN started_at IS NOT NULL THEN 'ONGOING'::trip_stop_status
                            ELSE 'PENDING'::trip_stop_status
                        END
                    ) STORED,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_trip_stops_sequence ON trip_stops (trip_id, sequence_number);
CREATE INDEX idx_trip_stops_location_id ON trip_stops (location_id);

CREATE TRIGGER set_updated_at_trip_stops
    BEFORE UPDATE ON trip_stops
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE FUNCTION trg_validate_stop_location_has_pdc()
RETURNS TRIGGER AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM counters
        WHERE location_id = NEW.location_id AND type = 'PDC' AND deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Trip Stop harus menuju lokasi yang punya minimal 1 Counter bertipe PDC';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_stop_location_has_pdc
    BEFORE INSERT OR UPDATE ON trip_stops
    FOR EACH ROW EXECUTE FUNCTION trg_validate_stop_location_has_pdc();

CREATE TABLE trip_stop_orders (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_stop_id    UUID NOT NULL REFERENCES trip_stops(id) ON DELETE CASCADE,
    order_id        UUID NOT NULL REFERENCES orders(id),
    deleted_at      TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_trip_stop_orders
    ON trip_stop_orders (trip_stop_id, order_id) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX uq_trip_stop_orders_order_once
    ON trip_stop_orders (order_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_trip_stop_orders_stop_id ON trip_stop_orders (trip_stop_id);

CREATE FUNCTION trg_validate_stop_order_location_match()
RETURNS TRIGGER AS $$
DECLARE
    v_stop_location  UUID;
    v_order_location UUID;
BEGIN
    SELECT location_id INTO v_stop_location FROM trip_stops WHERE id = NEW.trip_stop_id;
    SELECT c.location_id INTO v_order_location
    FROM orders o JOIN counters c ON c.id = o.counter_id WHERE o.id = NEW.order_id;

    IF v_stop_location IS DISTINCT FROM v_order_location THEN
        RAISE EXCEPTION 'Order ini milik Counter di lokasi fisik yang berbeda dengan Trip Stop tujuan';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_stop_order_location_match
    BEFORE INSERT ON trip_stop_orders
    FOR EACH ROW EXECUTE FUNCTION trg_validate_stop_order_location_match();

-- Validasi urutan stop ketat & syarat complete stop
CREATE FUNCTION trg_validate_stop_sequential_execution()
RETURNS TRIGGER AS $$
DECLARE
    v_trip_status trip_status;
BEGIN
    SELECT status INTO v_trip_status FROM delivery_trips WHERE id = NEW.trip_id;

    IF OLD.cancelled_at IS NOT NULL
       AND (
           NEW.started_at IS DISTINCT FROM OLD.started_at
           OR NEW.arrived_at IS DISTINCT FROM OLD.arrived_at
           OR NEW.completed_at IS DISTINCT FROM OLD.completed_at
       ) THEN
        RAISE EXCEPTION 'Trip Stop yang sudah CANCELLED tidak dapat diubah lagi';
    END IF;

    IF NEW.arrived_at IS NOT NULL AND OLD.arrived_at IS NULL THEN
        IF v_trip_status <> 'ONGOING' OR NEW.started_at IS NULL THEN
            RAISE EXCEPTION 'Trip dan Stop harus berstatus ONGOING sebelum Driver dapat menandai stop ARRIVED';
        END IF;

        IF EXISTS (
            SELECT 1 FROM trip_stops
            WHERE trip_id = NEW.trip_id
              AND sequence_number < NEW.sequence_number
              AND completed_at IS NULL
        ) THEN
            RAISE EXCEPTION 'Stop sebelumnya harus berstatus COMPLETED sebelum tiba di stop urutan %', NEW.sequence_number;
        END IF;
    END IF;

    IF NEW.completed_at IS NOT NULL AND OLD.completed_at IS NULL THEN
        IF NEW.arrived_at IS NULL THEN
            RAISE EXCEPTION 'Stop harus berstatus ARRIVED sebelum ditandai COMPLETED';
        END IF;

        IF EXISTS (
            SELECT 1
            FROM trip_stop_orders tso
            JOIN orders o ON o.id = tso.order_id
            WHERE tso.trip_stop_id = NEW.id
              AND tso.deleted_at IS NULL
              AND o.status NOT IN ('DELIVERED', 'PARTIAL_DELIVERED')
        ) THEN
            RAISE EXCEPTION 'Semua Order pada stop ini harus sudah dikonfirmasi received (DELIVERED/PARTIAL_DELIVERED) sebelum stop COMPLETED';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_stop_sequential_execution
    BEFORE UPDATE ON trip_stops
    FOR EACH ROW EXECUTE FUNCTION trg_validate_stop_sequential_execution();

-- Auto-complete delivery_trips ketika seluruh stop pada trip tersebut sudah COMPLETED
CREATE FUNCTION trg_auto_complete_delivery_trip()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.completed_at IS NOT NULL AND OLD.completed_at IS NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM trip_stops
            WHERE trip_id = NEW.trip_id
              AND completed_at IS NULL
              AND cancelled_at IS NULL
        ) THEN
            UPDATE delivery_trips
            SET status = 'COMPLETED'
            WHERE id = NEW.trip_id
              AND status = 'ONGOING';
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER auto_complete_delivery_trip
    AFTER UPDATE ON trip_stops
    FOR EACH ROW EXECUTE FUNCTION trg_auto_complete_delivery_trip();

-- Trigger Box Usage & Delivered (setelah trip_stops/trip_stop_orders tersedia agar bisa lookup trip_id)

CREATE FUNCTION trg_validate_box_usage_status()
RETURNS TRIGGER AS $$
DECLARE
    v_status box_status;
BEGIN
    SELECT status INTO v_status FROM container_boxes WHERE id = NEW.container_box_id;
    IF v_status <> 'AVAILABLE' THEN
        RAISE EXCEPTION 'Container Box % berstatus % (bukan AVAILABLE), tidak bisa dipakai untuk Order baru',
            NEW.container_box_id, v_status;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_box_usage_status
    BEFORE INSERT ON order_box_usages
    FOR EACH ROW EXECUTE FUNCTION trg_validate_box_usage_status();

CREATE FUNCTION trg_transition_box_on_usage()
RETURNS TRIGGER AS $$
DECLARE
    v_old_status  box_status;
    v_old_counter UUID;
BEGIN
    SELECT status, current_counter_id INTO v_old_status, v_old_counter
    FROM container_boxes WHERE id = NEW.container_box_id;

    UPDATE container_boxes SET status = 'TRANSIT' WHERE id = NEW.container_box_id;

    PERFORM fn_record_box_movement(
        NEW.container_box_id, v_old_status, 'TRANSIT',
        v_old_counter, v_old_counter,
        NEW.order_id, NULL, 'Box di-assign untuk pengiriman Order (packing)'
    );

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER transition_box_on_usage
    AFTER INSERT ON order_box_usages
    FOR EACH ROW EXECUTE FUNCTION trg_transition_box_on_usage();

CREATE FUNCTION trg_transition_boxes_on_order_delivered()
RETURNS TRIGGER AS $$
DECLARE
    v_box     RECORD;
    v_trip_id UUID;
BEGIN
    IF NEW.status IN ('DELIVERED', 'PARTIAL_DELIVERED') AND OLD.status NOT IN ('DELIVERED', 'PARTIAL_DELIVERED') THEN
        SELECT ts.trip_id INTO v_trip_id
        FROM trip_stop_orders tso
        JOIN trip_stops ts ON ts.id = tso.trip_stop_id
        WHERE tso.order_id = NEW.id
          AND tso.deleted_at IS NULL
        ORDER BY tso.created_at DESC
        LIMIT 1;

        FOR v_box IN
            SELECT cb.id, cb.status AS old_status, cb.current_counter_id AS old_counter
            FROM container_boxes cb
            JOIN order_box_usages obu ON obu.container_box_id = cb.id
            WHERE obu.order_id = NEW.id AND cb.status = 'TRANSIT'
        LOOP
            UPDATE container_boxes
            SET status = 'AT_PDC', current_counter_id = NEW.counter_id
            WHERE id = v_box.id;

            PERFORM fn_record_box_movement(
                v_box.id, v_box.old_status, 'AT_PDC',
                v_box.old_counter, NEW.counter_id,
                NEW.id, v_trip_id, 'Box tiba di PDC bersama Order'
            );
        END LOOP;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER transition_boxes_on_order_delivered
    AFTER UPDATE ON orders
    FOR EACH ROW EXECUTE FUNCTION trg_transition_boxes_on_order_delivered();

-- Trigger Order Box Returns

CREATE FUNCTION trg_validate_order_box_return_counter_is_pdc()
RETURNS TRIGGER AS $$
DECLARE
    v_type counter_type;
BEGIN
    SELECT type INTO v_type FROM counters WHERE id = NEW.counter_id;
    IF v_type <> 'PDC' THEN
        RAISE EXCEPTION 'Box Return hanya boleh didaftarkan untuk Counter bertipe PDC';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_order_box_return_counter_is_pdc
    BEFORE INSERT OR UPDATE ON order_box_returns
    FOR EACH ROW EXECUTE FUNCTION trg_validate_order_box_return_counter_is_pdc();

CREATE FUNCTION trg_validate_box_return_order_counter_match()
RETURNS TRIGGER AS $$
DECLARE
    v_order_counter_id UUID;
BEGIN
    IF NEW.order_id IS NOT NULL THEN
        SELECT counter_id INTO v_order_counter_id FROM orders WHERE id = NEW.order_id;
        IF v_order_counter_id IS DISTINCT FROM NEW.counter_id THEN
            RAISE EXCEPTION 'Order yang ditautkan berasal dari Counter berbeda dengan Box Return ini';
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_box_return_order_counter_match
    BEFORE INSERT OR UPDATE ON order_box_returns
    FOR EACH ROW EXECUTE FUNCTION trg_validate_box_return_order_counter_match();

CREATE FUNCTION trg_validate_box_return_at_pdc()
RETURNS TRIGGER AS $$
DECLARE
    v_box_counter_id UUID;
    v_box_status     box_status;
BEGIN
    SELECT current_counter_id, status INTO v_box_counter_id, v_box_status
    FROM container_boxes WHERE id = NEW.container_box_id;

    IF v_box_status IS DISTINCT FROM 'AT_PDC' THEN
        RAISE EXCEPTION 'Container Box % berstatus % (bukan AT_PDC), tidak bisa didaftarkan untuk pengembalian',
            NEW.container_box_id, v_box_status;
    END IF;

    IF v_box_counter_id IS DISTINCT FROM NEW.counter_id THEN
        RAISE EXCEPTION 'Container Box % secara fisik tidak berada di Counter yang didaftarkan',
            NEW.container_box_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_box_return_at_pdc
    BEFORE INSERT ON order_box_returns
    FOR EACH ROW EXECUTE FUNCTION trg_validate_box_return_at_pdc();

CREATE TABLE trip_stop_box_pickups (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_stop_id        UUID NOT NULL REFERENCES trip_stops(id) ON DELETE CASCADE,
    order_box_return_id UUID NOT NULL REFERENCES order_box_returns(id),
    is_picked_up        BOOLEAN NOT NULL DEFAULT FALSE,
    picked_up_at        TIMESTAMPTZ,
    deleted_at          TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_trip_stop_box_pickups
    ON trip_stop_box_pickups (trip_stop_id, order_box_return_id) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX uq_trip_stop_box_pickups_return_once
    ON trip_stop_box_pickups (order_box_return_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_trip_stop_box_pickups_stop_id ON trip_stop_box_pickups (trip_stop_id);
CREATE INDEX idx_trip_stop_box_pickups_return_id ON trip_stop_box_pickups (order_box_return_id);

CREATE TRIGGER set_updated_at_trip_stop_box_pickups
    BEFORE UPDATE ON trip_stop_box_pickups
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE FUNCTION trg_validate_stop_box_pickup_location_match()
RETURNS TRIGGER AS $$
DECLARE
    v_stop_location UUID;
    v_box_location  UUID;
BEGIN
    SELECT location_id INTO v_stop_location FROM trip_stops WHERE id = NEW.trip_stop_id;

    SELECT c.location_id INTO v_box_location
    FROM order_box_returns obr
    JOIN counters c ON c.id = obr.counter_id
    WHERE obr.id = NEW.order_box_return_id;

    IF v_stop_location IS DISTINCT FROM v_box_location THEN
        RAISE EXCEPTION 'Box Return ini berada di lokasi fisik yang berbeda dengan Trip Stop tujuan';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_stop_box_pickup_location_match
    BEFORE INSERT ON trip_stop_box_pickups
    FOR EACH ROW EXECUTE FUNCTION trg_validate_stop_box_pickup_location_match();

CREATE FUNCTION trg_validate_box_pickup_not_returned()
RETURNS TRIGGER AS $$
DECLARE
    v_returned_at  TIMESTAMPTZ;
    v_cancelled_at TIMESTAMPTZ;
BEGIN
    SELECT returned_at, cancelled_at INTO v_returned_at, v_cancelled_at
    FROM order_box_returns WHERE id = NEW.order_box_return_id;

    IF v_returned_at IS NOT NULL THEN
        RAISE EXCEPTION 'Box Return ini sudah berstatus RETURNED, tidak bisa diambil lagi';
    END IF;
    IF v_cancelled_at IS NOT NULL THEN
        RAISE EXCEPTION 'Box Return ini sudah berstatus CANCELLED, tidak bisa diambil lagi';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_box_pickup_not_returned
    BEFORE INSERT ON trip_stop_box_pickups
    FOR EACH ROW EXECUTE FUNCTION trg_validate_box_pickup_not_returned();

CREATE FUNCTION trg_transition_box_on_pickup()
RETURNS TRIGGER AS $$
DECLARE
    v_box_id            UUID;
    v_order_id          UUID;
    v_old_status        box_status;
    v_old_counter       UUID;
    v_trip_id           UUID;
    v_should_transition BOOLEAN;
BEGIN
    IF TG_OP = 'INSERT' THEN
        v_should_transition := (NEW.is_picked_up = TRUE OR NEW.picked_up_at IS NOT NULL);
    ELSE
        v_should_transition := (NEW.is_picked_up = TRUE OR NEW.picked_up_at IS NOT NULL)
            AND (OLD.is_picked_up = FALSE AND OLD.picked_up_at IS NULL);
    END IF;

    IF v_should_transition THEN
        IF NEW.picked_up_at IS NULL THEN
            NEW.picked_up_at := now();
        END IF;
        NEW.is_picked_up := TRUE;

        SELECT container_box_id, order_id INTO v_box_id, v_order_id
        FROM order_box_returns WHERE id = NEW.order_box_return_id;

        SELECT status, current_counter_id INTO v_old_status, v_old_counter
        FROM container_boxes WHERE id = v_box_id;

        SELECT trip_id INTO v_trip_id FROM trip_stops WHERE id = NEW.trip_stop_id;

        IF v_old_status = 'AT_PDC' THEN
            UPDATE container_boxes SET status = 'TRANSIT' WHERE id = v_box_id;

            PERFORM fn_record_box_movement(
                v_box_id, v_old_status, 'TRANSIT',
                v_old_counter, v_old_counter,
                v_order_id, v_trip_id, 'Box dijemput Driver di PDC'
            );
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER transition_box_on_pickup
    BEFORE INSERT OR UPDATE ON trip_stop_box_pickups
    FOR EACH ROW EXECUTE FUNCTION trg_transition_box_on_pickup();

CREATE FUNCTION trg_transition_box_on_return()
RETURNS TRIGGER AS $$
DECLARE
    v_old_status   box_status;
    v_old_counter  UUID;
    v_warehouse_id UUID;
    v_trip_id      UUID;
BEGIN
    IF NEW.returned_at IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.returned_at IS NULL) THEN
        SELECT status, current_counter_id INTO v_old_status, v_old_counter
        FROM container_boxes WHERE id = NEW.container_box_id;

        SELECT id INTO v_warehouse_id
        FROM counters WHERE type = 'WAREHOUSE' AND deleted_at IS NULL LIMIT 1;

        SELECT ts.trip_id INTO v_trip_id
        FROM trip_stop_box_pickups tsbp
        JOIN trip_stops ts ON ts.id = tsbp.trip_stop_id
        WHERE tsbp.order_box_return_id = NEW.id
          AND tsbp.deleted_at IS NULL
        ORDER BY tsbp.created_at DESC
        LIMIT 1;

        UPDATE container_boxes
        SET status = 'AVAILABLE', current_counter_id = v_warehouse_id
        WHERE id = NEW.container_box_id;

        PERFORM fn_record_box_movement(
            NEW.container_box_id, v_old_status, 'AVAILABLE',
            v_old_counter, v_warehouse_id,
            NEW.order_id, v_trip_id, 'Box terverifikasi tiba kembali di Warehouse'
        );
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER transition_box_on_return
    AFTER INSERT OR UPDATE ON order_box_returns
    FOR EACH ROW EXECUTE FUNCTION trg_transition_box_on_return();

-- =====================================================================
-- 10. RECEIVING DETAILS
-- =====================================================================

CREATE TABLE order_receiving_film_details (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_receiving_id      UUID NOT NULL REFERENCES order_receivings(id) ON DELETE CASCADE,
    order_film_detail_id    UUID NOT NULL REFERENCES order_film_details(id),
    quantity_received       INTEGER NOT NULL DEFAULT 0 CHECK (quantity_received >= 0),
    notes                   TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_order_receiving_film_details
    ON order_receiving_film_details (order_receiving_id, order_film_detail_id);
CREATE INDEX idx_order_receiving_film_details_receiving_id
    ON order_receiving_film_details (order_receiving_id);
CREATE INDEX idx_order_receiving_film_details_detail_id
    ON order_receiving_film_details (order_film_detail_id);

CREATE TRIGGER set_updated_at_order_receiving_film_details
    BEFORE UPDATE ON order_receiving_film_details
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE FUNCTION trg_validate_receiving_film_order_match()
RETURNS TRIGGER AS $$
DECLARE
    v_receiving_order_id UUID;
    v_detail_order_id    UUID;
BEGIN
    SELECT order_id INTO v_receiving_order_id
    FROM order_receivings WHERE id = NEW.order_receiving_id;

    SELECT ofr.order_id INTO v_detail_order_id
    FROM order_film_details ofd
    JOIN order_film_requests ofr ON ofr.id = ofd.order_film_request_id
    WHERE ofd.id = NEW.order_film_detail_id;

    IF v_receiving_order_id IS DISTINCT FROM v_detail_order_id THEN
        RAISE EXCEPTION 'Item film ini bukan milik Order yang sama dengan Order Receiving tujuan';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_receiving_film_order_match
    BEFORE INSERT OR UPDATE ON order_receiving_film_details
    FOR EACH ROW EXECUTE FUNCTION trg_validate_receiving_film_order_match();

CREATE FUNCTION trg_validate_receiving_film_quantity()
RETURNS TRIGGER AS $$
DECLARE
    v_requested_quantity INTEGER;
BEGIN
    SELECT total_quantity INTO v_requested_quantity
    FROM order_film_details WHERE id = NEW.order_film_detail_id;

    IF NEW.quantity_received > v_requested_quantity THEN
        RAISE EXCEPTION
            'quantity_received (%) tidak boleh melebihi total_quantity yang diminta (%)',
            NEW.quantity_received, v_requested_quantity;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_receiving_film_quantity
    BEFORE INSERT OR UPDATE ON order_receiving_film_details
    FOR EACH ROW EXECUTE FUNCTION trg_validate_receiving_film_quantity();

CREATE TABLE order_receiving_inventory_details (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_receiving_id          UUID NOT NULL REFERENCES order_receivings(id) ON DELETE CASCADE,
    order_inventory_detail_id   UUID NOT NULL REFERENCES order_inventory_details(id),
    quantity_received           NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (quantity_received >= 0),
    notes                       TEXT,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_order_receiving_inventory_details
    ON order_receiving_inventory_details (order_receiving_id, order_inventory_detail_id);
CREATE INDEX idx_order_receiving_inventory_details_receiving_id
    ON order_receiving_inventory_details (order_receiving_id);
CREATE INDEX idx_order_receiving_inventory_details_detail_id
    ON order_receiving_inventory_details (order_inventory_detail_id);

CREATE TRIGGER set_updated_at_order_receiving_inventory_details
    BEFORE UPDATE ON order_receiving_inventory_details
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE FUNCTION trg_validate_receiving_inventory_order_match()
RETURNS TRIGGER AS $$
DECLARE
    v_receiving_order_id UUID;
    v_detail_order_id    UUID;
BEGIN
    SELECT order_id INTO v_receiving_order_id
    FROM order_receivings WHERE id = NEW.order_receiving_id;

    SELECT order_id INTO v_detail_order_id
    FROM order_inventory_details WHERE id = NEW.order_inventory_detail_id;

    IF v_receiving_order_id IS DISTINCT FROM v_detail_order_id THEN
        RAISE EXCEPTION 'Item inventory ini bukan milik Order yang sama dengan Order Receiving tujuan';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_receiving_inventory_order_match
    BEFORE INSERT OR UPDATE ON order_receiving_inventory_details
    FOR EACH ROW EXECUTE FUNCTION trg_validate_receiving_inventory_order_match();

CREATE FUNCTION trg_validate_receiving_inventory_quantity()
RETURNS TRIGGER AS $$
DECLARE
    v_requested_quantity NUMERIC(12, 2);
BEGIN
    SELECT quantity INTO v_requested_quantity
    FROM order_inventory_details WHERE id = NEW.order_inventory_detail_id;

    IF NEW.quantity_received > v_requested_quantity THEN
        RAISE EXCEPTION
            'quantity_received (%) tidak boleh melebihi quantity yang diminta (%)',
            NEW.quantity_received, v_requested_quantity;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_receiving_inventory_quantity
    BEFORE INSERT OR UPDATE ON order_receiving_inventory_details
    FOR EACH ROW EXECUTE FUNCTION trg_validate_receiving_inventory_quantity();

CREATE FUNCTION trg_sync_order_receiving_status()
RETURNS TRIGGER AS $$
DECLARE
    v_order_receiving_id UUID;
    v_order_id           UUID;
    v_incomplete         BOOLEAN;
    v_new_status         receiving_status;
BEGIN
    v_order_receiving_id := COALESCE(NEW.order_receiving_id, OLD.order_receiving_id);
    SELECT order_id INTO v_order_id FROM order_receivings WHERE id = v_order_receiving_id;

    SELECT
        EXISTS (
            SELECT 1
            FROM order_film_details ofd
            JOIN order_film_requests ofr ON ofr.id = ofd.order_film_request_id
            LEFT JOIN order_receiving_film_details orfd
                ON orfd.order_film_detail_id = ofd.id AND orfd.order_receiving_id = v_order_receiving_id
            WHERE ofr.order_id = v_order_id
              AND COALESCE(orfd.quantity_received, 0) < ofd.total_quantity
        )
        OR EXISTS (
            SELECT 1
            FROM order_inventory_details oid
            LEFT JOIN order_receiving_inventory_details orid
                ON orid.order_inventory_detail_id = oid.id AND orid.order_receiving_id = v_order_receiving_id
            WHERE oid.order_id = v_order_id
              AND COALESCE(orid.quantity_received, 0) < oid.quantity
        )
    INTO v_incomplete;

    v_new_status := CASE WHEN v_incomplete THEN 'PARTIAL_DELIVERED' ELSE 'DELIVERED' END::receiving_status;

    UPDATE order_receivings
    SET status = v_new_status
    WHERE id = v_order_receiving_id
      AND status IS DISTINCT FROM v_new_status;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER sync_order_receiving_status_film
    AFTER INSERT OR UPDATE ON order_receiving_film_details
    FOR EACH ROW EXECUTE FUNCTION trg_sync_order_receiving_status();

CREATE TRIGGER sync_order_receiving_status_inventory
    AFTER INSERT OR UPDATE ON order_receiving_inventory_details
    FOR EACH ROW EXECUTE FUNCTION trg_sync_order_receiving_status();

-- =====================================================================
-- 11. MATERIAL RETURNS + OPTIONAL CONTAINER BOXES
-- =====================================================================

CREATE FUNCTION trg_validate_material_return_counter_is_pdc()
RETURNS TRIGGER AS $$
DECLARE
    v_type counter_type;
BEGIN
    SELECT type INTO v_type FROM counters WHERE id = NEW.counter_id;
    IF v_type <> 'PDC' THEN
        RAISE EXCEPTION 'Material Return hanya boleh dibuat untuk Counter bertipe PDC';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_material_return_counter_is_pdc
    BEFORE INSERT OR UPDATE ON material_returns
    FOR EACH ROW EXECUTE FUNCTION trg_validate_material_return_counter_is_pdc();

CREATE FUNCTION trg_validate_material_return_counter_active()
RETURNS TRIGGER AS $$
DECLARE
    v_counter_deleted TIMESTAMPTZ;
BEGIN
    SELECT deleted_at INTO v_counter_deleted FROM counters WHERE id = NEW.counter_id;
    IF v_counter_deleted IS NOT NULL THEN
        RAISE EXCEPTION 'Counter ini sudah non-aktif (soft-deleted), tidak bisa membuat Material Return baru';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_material_return_counter_active
    BEFORE INSERT ON material_returns
    FOR EACH ROW EXECUTE FUNCTION trg_validate_material_return_counter_active();

CREATE FUNCTION trg_validate_material_return_requester_access()
RETURNS TRIGGER AS $$
DECLARE
    v_role_code VARCHAR(30);
BEGIN
    SELECT r.code INTO v_role_code
    FROM users u
    LEFT JOIN roles r ON r.id = u.role_id
    WHERE u.id = NEW.requested_by;

    IF v_role_code = 'SUPER_ADMIN' THEN
        RETURN NEW;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM user_counters
        WHERE user_id = NEW.requested_by AND counter_id = NEW.counter_id
    ) THEN
        RAISE EXCEPTION 'Requester tidak terdaftar di Counter asal Material Return ini';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_material_return_requester_access
    BEFORE INSERT ON material_returns
    FOR EACH ROW EXECUTE FUNCTION trg_validate_material_return_requester_access();

CREATE TABLE material_return_boxes (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    material_return_id  UUID NOT NULL REFERENCES material_returns(id) ON DELETE CASCADE,
    container_box_id    UUID NOT NULL REFERENCES container_boxes(id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (material_return_id, container_box_id)
);

CREATE INDEX idx_material_return_boxes_return_id ON material_return_boxes (material_return_id);
CREATE INDEX idx_material_return_boxes_box_id ON material_return_boxes (container_box_id);

CREATE FUNCTION trg_validate_material_return_box_at_pdc()
RETURNS TRIGGER AS $$
DECLARE
    v_return_counter_id UUID;
    v_box_counter_id    UUID;
    v_box_status        box_status;
BEGIN
    SELECT counter_id INTO v_return_counter_id FROM material_returns WHERE id = NEW.material_return_id;
    SELECT current_counter_id, status INTO v_box_counter_id, v_box_status
    FROM container_boxes WHERE id = NEW.container_box_id AND deleted_at IS NULL;

    IF v_box_status IS DISTINCT FROM 'AT_PDC' THEN
        RAISE EXCEPTION 'Container Box % berstatus % (bukan AT_PDC), tidak bisa dipakai untuk Material Return',
            NEW.container_box_id, v_box_status;
    END IF;

    IF v_box_counter_id IS DISTINCT FROM v_return_counter_id THEN
        RAISE EXCEPTION 'Container Box % secara fisik tidak berada di Counter PDC asal Material Return',
            NEW.container_box_id;
    END IF;

    IF EXISTS (
        SELECT 1 FROM order_box_returns
        WHERE container_box_id = NEW.container_box_id
          AND returned_at IS NULL
          AND cancelled_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Container Box % sedang terdaftar pada antrean Box Return PENDING', NEW.container_box_id;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM material_return_boxes mrb
        JOIN material_returns mr ON mr.id = mrb.material_return_id
        WHERE mrb.container_box_id = NEW.container_box_id
          AND mrb.material_return_id <> NEW.material_return_id
          AND mr.status IN ('PENDING', 'IN_TRANSIT')
    ) THEN
        RAISE EXCEPTION 'Container Box % sedang dipakai pada Material Return aktif lain', NEW.container_box_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_material_return_box_at_pdc
    BEFORE INSERT ON material_return_boxes
    FOR EACH ROW EXECUTE FUNCTION trg_validate_material_return_box_at_pdc();

CREATE TABLE material_return_details (
    id                              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    material_return_id              UUID NOT NULL REFERENCES material_returns(id) ON DELETE CASCADE,
    order_film_detail_id            UUID NOT NULL REFERENCES order_film_details(id),
    order_receiving_film_detail_id  UUID REFERENCES order_receiving_film_details(id),
    quantity                        INTEGER NOT NULL CHECK (quantity > 0),
    reason                          return_reason NOT NULL,
    resolution_status               return_resolution_status NOT NULL DEFAULT 'PENDING_DECISION',
    replacement_order_id            UUID REFERENCES orders(id),
    created_at                      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_material_return_details_replacement
        CHECK (replacement_order_id IS NULL OR resolution_status = 'WILL_REPLACE')
);

CREATE INDEX idx_material_return_details_return_id ON material_return_details (material_return_id);
CREATE INDEX idx_material_return_details_film_detail_id ON material_return_details (order_film_detail_id);
CREATE INDEX idx_material_return_details_receiving_detail_id ON material_return_details (order_receiving_film_detail_id);
CREATE INDEX idx_material_return_details_replacement_order_id ON material_return_details (replacement_order_id);

CREATE TRIGGER set_updated_at_material_return_details
    BEFORE UPDATE ON material_return_details
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE FUNCTION trg_validate_return_detail_counter_match()
RETURNS TRIGGER AS $$
DECLARE
    v_return_counter_id UUID;
    v_detail_counter_id UUID;
BEGIN
    SELECT counter_id INTO v_return_counter_id
    FROM material_returns WHERE id = NEW.material_return_id;

    SELECT o.counter_id INTO v_detail_counter_id
    FROM order_film_details ofd
    JOIN order_film_requests ofr ON ofr.id = ofd.order_film_request_id
    JOIN orders o ON o.id = ofr.order_id
    WHERE ofd.id = NEW.order_film_detail_id;

    IF v_return_counter_id IS DISTINCT FROM v_detail_counter_id THEN
        RAISE EXCEPTION 'Item film ini bukan berasal dari Counter yang sama dengan Material Return tujuan';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_return_detail_counter_match
    BEFORE INSERT OR UPDATE ON material_return_details
    FOR EACH ROW EXECUTE FUNCTION trg_validate_return_detail_counter_match();

CREATE FUNCTION trg_validate_return_detail_quantity()
RETURNS TRIGGER AS $$
DECLARE
    v_quantity_received INTEGER;
    v_already_returned  INTEGER;
BEGIN
    SELECT quantity_received INTO v_quantity_received
    FROM order_receiving_film_details
    WHERE order_film_detail_id = NEW.order_film_detail_id;

    IF v_quantity_received IS NULL THEN
        RAISE EXCEPTION 'Item film ini belum pernah dikonfirmasi diterima (order_receiving_film_details), tidak bisa diretur';
    END IF;

    SELECT COALESCE(SUM(quantity), 0) INTO v_already_returned
    FROM material_return_details
    WHERE order_film_detail_id = NEW.order_film_detail_id
      AND id <> NEW.id;

    IF (v_already_returned + NEW.quantity) > v_quantity_received THEN
        RAISE EXCEPTION 'Total quantity retur (%) melebihi quantity yang diterima (%) untuk item ini',
            (v_already_returned + NEW.quantity), v_quantity_received;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_return_detail_quantity
    BEFORE INSERT OR UPDATE ON material_return_details
    FOR EACH ROW EXECUTE FUNCTION trg_validate_return_detail_quantity();

CREATE FUNCTION trg_validate_return_receiving_detail_match()
RETURNS TRIGGER AS $$
DECLARE
    v_receiving_detail_film_id UUID;
BEGIN
    IF NEW.order_receiving_film_detail_id IS NOT NULL THEN
        SELECT order_film_detail_id INTO v_receiving_detail_film_id
        FROM order_receiving_film_details
        WHERE id = NEW.order_receiving_film_detail_id;

        IF v_receiving_detail_film_id IS DISTINCT FROM NEW.order_film_detail_id THEN
            RAISE EXCEPTION 'order_receiving_film_detail_id yang dipilih tidak berasal dari order_film_detail_id yang sama';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_return_receiving_detail_match
    BEFORE INSERT OR UPDATE ON material_return_details
    FOR EACH ROW EXECUTE FUNCTION trg_validate_return_receiving_detail_match();

CREATE FUNCTION trg_validate_replacement_order_counter_match()
RETURNS TRIGGER AS $$
DECLARE
    v_return_counter_id            UUID;
    v_replacement_order_counter_id UUID;
BEGIN
    IF NEW.replacement_order_id IS NOT NULL THEN
        SELECT counter_id INTO v_return_counter_id
        FROM material_returns WHERE id = NEW.material_return_id;

        SELECT counter_id INTO v_replacement_order_counter_id
        FROM orders WHERE id = NEW.replacement_order_id;

        IF v_return_counter_id IS DISTINCT FROM v_replacement_order_counter_id THEN
            RAISE EXCEPTION 'Order pengganti harus untuk Counter yang sama dengan Material Return ini';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_replacement_order_counter_match
    BEFORE INSERT OR UPDATE ON material_return_details
    FOR EACH ROW EXECUTE FUNCTION trg_validate_replacement_order_counter_match();

CREATE TABLE trip_stop_material_returns (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_stop_id        UUID NOT NULL REFERENCES trip_stops(id) ON DELETE CASCADE,
    material_return_id  UUID NOT NULL REFERENCES material_returns(id),
    deleted_at          TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_trip_stop_material_returns
    ON trip_stop_material_returns (trip_stop_id, material_return_id) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX uq_trip_stop_material_returns_once
    ON trip_stop_material_returns (material_return_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_trip_stop_material_returns_stop_id ON trip_stop_material_returns (trip_stop_id);

CREATE FUNCTION trg_validate_stop_return_location_match()
RETURNS TRIGGER AS $$
DECLARE
    v_stop_location   UUID;
    v_return_location UUID;
BEGIN
    SELECT location_id INTO v_stop_location FROM trip_stops WHERE id = NEW.trip_stop_id;

    SELECT c.location_id INTO v_return_location
    FROM material_returns mr JOIN counters c ON c.id = mr.counter_id
    WHERE mr.id = NEW.material_return_id;

    IF v_stop_location IS DISTINCT FROM v_return_location THEN
        RAISE EXCEPTION 'Material Return ini milik Counter di lokasi fisik yang berbeda dengan Trip Stop tujuan';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER validate_stop_return_location_match
    BEFORE INSERT ON trip_stop_material_returns
    FOR EACH ROW EXECUTE FUNCTION trg_validate_stop_return_location_match();

CREATE FUNCTION trg_sync_return_status_in_transit()
RETURNS TRIGGER AS $$
DECLARE
    v_trip_id UUID;
    v_box     RECORD;
BEGIN
    IF NEW.deleted_at IS NULL THEN
        UPDATE material_returns
        SET status = 'IN_TRANSIT'
        WHERE id = NEW.material_return_id AND status = 'PENDING';

        SELECT trip_id INTO v_trip_id FROM trip_stops WHERE id = NEW.trip_stop_id;

        FOR v_box IN
            SELECT cb.id, cb.status AS old_status, cb.current_counter_id AS old_counter
            FROM material_return_boxes mrb
            JOIN container_boxes cb ON cb.id = mrb.container_box_id
            WHERE mrb.material_return_id = NEW.material_return_id
              AND cb.status = 'AT_PDC'
        LOOP
            UPDATE container_boxes SET status = 'TRANSIT' WHERE id = v_box.id;
            PERFORM fn_record_box_movement(
                v_box.id, v_box.old_status, 'TRANSIT',
                v_box.old_counter, v_box.old_counter,
                NULL, v_trip_id, 'Box diangkut bersama Material Return dari PDC', NEW.material_return_id
            );
        END LOOP;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER sync_return_status_in_transit
    AFTER INSERT ON trip_stop_material_returns
    FOR EACH ROW EXECUTE FUNCTION trg_sync_return_status_in_transit();

CREATE FUNCTION trg_sync_return_status_received()
RETURNS TRIGGER AS $$
DECLARE
    v_warehouse_id UUID;
    v_trip_id      UUID;
    v_box          RECORD;
BEGIN
    IF NEW.confirmed_at IS NOT NULL AND OLD.confirmed_at IS NULL THEN
        NEW.status := 'RECEIVED_AT_WAREHOUSE';

        SELECT id INTO v_warehouse_id
        FROM counters WHERE type = 'WAREHOUSE' AND deleted_at IS NULL LIMIT 1;

        SELECT ts.trip_id INTO v_trip_id
        FROM trip_stop_material_returns tsmr
        JOIN trip_stops ts ON ts.id = tsmr.trip_stop_id
        WHERE tsmr.material_return_id = NEW.id AND tsmr.deleted_at IS NULL
        ORDER BY tsmr.created_at DESC
        LIMIT 1;

        FOR v_box IN
            SELECT cb.id, cb.status AS old_status, cb.current_counter_id AS old_counter
            FROM material_return_boxes mrb
            JOIN container_boxes cb ON cb.id = mrb.container_box_id
            WHERE mrb.material_return_id = NEW.id
        LOOP
            UPDATE container_boxes
            SET status = 'AVAILABLE', current_counter_id = v_warehouse_id
            WHERE id = v_box.id;

            PERFORM fn_record_box_movement(
                v_box.id, v_box.old_status, 'AVAILABLE',
                v_box.old_counter, v_warehouse_id,
                NULL, v_trip_id, 'Box Material Return terverifikasi tiba di Warehouse', NEW.id
            );
        END LOOP;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER sync_return_status_received
    BEFORE UPDATE ON material_returns
    FOR EACH ROW EXECUTE FUNCTION trg_sync_return_status_received();

-- Sinkronisasi Trip Stop saat Trip dimulai: seluruh stop PENDING -> ONGOING secara serentak
CREATE FUNCTION trg_sync_trip_stops_on_trip_start()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status = 'ONGOING' AND OLD.status IS DISTINCT FROM 'ONGOING' THEN
        UPDATE trip_stops
        SET started_at = now()
        WHERE trip_id = NEW.id
          AND started_at IS NULL
          AND cancelled_at IS NULL;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER sync_trip_stops_on_trip_start
    AFTER UPDATE ON delivery_trips
    FOR EACH ROW EXECUTE FUNCTION trg_sync_trip_stops_on_trip_start();

-- Pembatalan Trip: ubah Trip Stop ke CANCELLED, lepas Order (SCHEDULED -> READY_TO_SHIP), Retur Material, & Box Pickup
CREATE FUNCTION trg_release_trip_stops_on_cancel()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status = 'CANCELLED' AND OLD.status IS DISTINCT FROM 'CANCELLED' THEN
        UPDATE trip_stops
        SET cancelled_at = now()
        WHERE trip_id = NEW.id
          AND cancelled_at IS NULL
          AND completed_at IS NULL;

        UPDATE orders
        SET status = 'READY_TO_SHIP'
        WHERE status = 'SCHEDULED'
          AND id IN (
              SELECT tso.order_id
              FROM trip_stop_orders tso
              JOIN trip_stops ts ON ts.id = tso.trip_stop_id
              WHERE ts.trip_id = NEW.id AND tso.deleted_at IS NULL
          );

        UPDATE trip_stop_orders
        SET deleted_at = now()
        WHERE deleted_at IS NULL
          AND trip_stop_id IN (SELECT id FROM trip_stops WHERE trip_id = NEW.id);

        UPDATE trip_stop_material_returns
        SET deleted_at = now()
        WHERE deleted_at IS NULL
          AND trip_stop_id IN (SELECT id FROM trip_stops WHERE trip_id = NEW.id);

        UPDATE trip_stop_box_pickups
        SET deleted_at = now()
        WHERE deleted_at IS NULL
          AND trip_stop_id IN (SELECT id FROM trip_stops WHERE trip_id = NEW.id);

        UPDATE material_returns
        SET status = 'PENDING'
        WHERE status = 'IN_TRANSIT'
          AND id IN (
              SELECT material_return_id FROM trip_stop_material_returns
              WHERE trip_stop_id IN (SELECT id FROM trip_stops WHERE trip_id = NEW.id)
          );
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER release_trip_stops_on_cancel
    AFTER UPDATE ON delivery_trips
    FOR EACH ROW EXECUTE FUNCTION trg_release_trip_stops_on_cancel();

-- =====================================================================
-- 11a. INVENTORY COMPLAINTS & STOCK MOVEMENTS
-- =====================================================================

CREATE TABLE inventory_complaints (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    complaint_number            VARCHAR(40) NOT NULL,
    order_id                    UUID NOT NULL REFERENCES orders(id),
    order_inventory_detail_id   UUID NOT NULL REFERENCES order_inventory_details(id),
    counter_id                  UUID NOT NULL REFERENCES counters(id),
    requested_by                UUID NOT NULL REFERENCES users(id),
    quantity_affected           NUMERIC(12, 2) NOT NULL CHECK (quantity_affected > 0),
    reason                      VARCHAR(100) NOT NULL,
    notes                       TEXT,
    status                      complaint_status NOT NULL DEFAULT 'PENDING',
    resolution_notes            TEXT,
    resolved_by                 UUID REFERENCES users(id),
    resolved_at                 TIMESTAMPTZ,
    replacement_order_id        UUID REFERENCES orders(id),
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_inventory_complaints_number ON inventory_complaints (complaint_number);
CREATE INDEX idx_inventory_complaints_order_id ON inventory_complaints (order_id);
CREATE INDEX idx_inventory_complaints_inv_detail_id ON inventory_complaints (order_inventory_detail_id);
CREATE INDEX idx_inventory_complaints_counter_id ON inventory_complaints (counter_id);
CREATE INDEX idx_inventory_complaints_requested_by ON inventory_complaints (requested_by);
CREATE INDEX idx_inventory_complaints_rep_order_id ON inventory_complaints (replacement_order_id);
CREATE INDEX idx_inventory_complaints_resolved_by ON inventory_complaints (resolved_by);
CREATE INDEX idx_inventory_complaints_status ON inventory_complaints (status);

CREATE TRIGGER set_updated_at_inventory_complaints
    BEFORE UPDATE ON inventory_complaints
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE TABLE inventory_stock_movements (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    counter_id              UUID NOT NULL REFERENCES counters(id),
    inventory_item_id       UUID NOT NULL REFERENCES inventory_items(id),
    movement_type           stock_movement_type NOT NULL,
    quantity_delta          NUMERIC(12, 2) NOT NULL,
    balance_after           NUMERIC(12, 2) NOT NULL CHECK (balance_after >= 0),
    order_id                UUID REFERENCES orders(id),
    inventory_complaint_id  UUID REFERENCES inventory_complaints(id),
    notes                   TEXT,
    created_by              UUID REFERENCES users(id),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_inv_stock_movements_counter_item ON inventory_stock_movements (counter_id, inventory_item_id);
CREATE INDEX idx_inv_stock_movements_item_id ON inventory_stock_movements (inventory_item_id);
CREATE INDEX idx_inv_stock_movements_order_id ON inventory_stock_movements (order_id);
CREATE INDEX idx_inv_stock_movements_complaint_id ON inventory_stock_movements (inventory_complaint_id);
CREATE INDEX idx_inv_stock_movements_created_by ON inventory_stock_movements (created_by);
CREATE INDEX idx_inv_stock_movements_created_at ON inventory_stock_movements (created_at);

-- =====================================================================
-- 11b. PROTEKSI SOFT-DELETE COUNTER & DELIVERY_LOCATIONS
-- =====================================================================

CREATE FUNCTION trg_protect_counter_soft_delete()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
        IF EXISTS (
            SELECT 1 FROM orders
            WHERE counter_id = NEW.id
              AND deleted_at IS NULL
              AND status NOT IN ('DELIVERED', 'PARTIAL_DELIVERED', 'REJECTED')
        ) THEN
            RAISE EXCEPTION 'Counter tidak dapat dihapus karena masih memiliki Order aktif';
        END IF;

        IF EXISTS (
            SELECT 1 FROM container_boxes
            WHERE current_counter_id = NEW.id AND deleted_at IS NULL
        ) THEN
            RAISE EXCEPTION 'Counter tidak dapat dihapus karena masih memiliki Container Box di lokasi ini';
        END IF;

        IF EXISTS (
            SELECT 1 FROM material_returns
            WHERE counter_id = NEW.id AND status IN ('PENDING', 'IN_TRANSIT')
        ) THEN
            RAISE EXCEPTION 'Counter tidak dapat dihapus karena masih memiliki Material Return aktif';
        END IF;

        IF EXISTS (
            SELECT 1 FROM inventory_complaints
            WHERE counter_id = NEW.id AND status = 'PENDING'
        ) THEN
            RAISE EXCEPTION 'Counter tidak dapat dihapus karena masih memiliki Inventory Complaint PENDING';
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER protect_counter_soft_delete
    BEFORE UPDATE ON counters
    FOR EACH ROW EXECUTE FUNCTION trg_protect_counter_soft_delete();

CREATE FUNCTION trg_protect_location_soft_delete()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
        IF EXISTS (
            SELECT 1
            FROM counters c
            JOIN orders o ON o.counter_id = c.id
            WHERE c.location_id = NEW.id
              AND o.deleted_at IS NULL
              AND o.status NOT IN ('DELIVERED', 'PARTIAL_DELIVERED', 'REJECTED')
        ) THEN
            RAISE EXCEPTION 'Lokasi tidak dapat dihapus karena masih memiliki Order aktif pada Counter terkait';
        END IF;

        IF EXISTS (
            SELECT 1
            FROM counters c
            JOIN container_boxes cb ON cb.current_counter_id = c.id
            WHERE c.location_id = NEW.id AND cb.deleted_at IS NULL
        ) THEN
            RAISE EXCEPTION 'Lokasi tidak dapat dihapus karena masih ada Container Box di Counter lokasi ini';
        END IF;

        IF EXISTS (
            SELECT 1
            FROM counters c
            JOIN material_returns mr ON mr.counter_id = c.id
            WHERE c.location_id = NEW.id AND mr.status IN ('PENDING', 'IN_TRANSIT')
        ) THEN
            RAISE EXCEPTION 'Lokasi tidak dapat dihapus karena masih memiliki Material Return aktif';
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER protect_location_soft_delete
    BEFORE UPDATE ON delivery_locations
    FOR EACH ROW EXECUTE FUNCTION trg_protect_location_soft_delete();

-- =====================================================================
-- 12. ATTACHMENTS (Hanya foto untuk order_receivings, material_returns, inventory_complaints)
-- =====================================================================

CREATE TABLE attachments (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    module_name     VARCHAR(50) NOT NULL CHECK (module_name IN ('order_receivings', 'material_returns', 'inventory_complaints')),
    record_id       UUID NOT NULL,
    storage_path    TEXT NOT NULL DEFAULT '',
    file_url        TEXT NOT NULL,
    file_name       VARCHAR(255),
    uploaded_by     UUID NOT NULL REFERENCES users(id),
    uploaded_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_attachments_module_record ON attachments (module_name, record_id);
CREATE INDEX idx_attachments_uploaded_by ON attachments (uploaded_by);

-- =====================================================================
-- 13. DEVICE TOKENS (FCM)
-- =====================================================================

CREATE TABLE device_tokens (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    fcm_token       TEXT NOT NULL,
    platform        VARCHAR(10) NOT NULL CHECK (platform IN ('ANDROID', 'IOS', 'WEB')),
    device_id       VARCHAR(150),
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    last_used_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(user_id, device_id)
);

CREATE UNIQUE INDEX uq_device_tokens_fcm_token ON device_tokens (fcm_token);
CREATE INDEX idx_device_tokens_is_active ON device_tokens (is_active);

CREATE TRIGGER set_updated_at_device_tokens
    BEFORE UPDATE ON device_tokens
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- =====================================================================
-- 14. AUDIT TRAIL & TRIGGERS
-- =====================================================================

CREATE TABLE audit_logs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID REFERENCES users(id),
    action          audit_action NOT NULL,
    module_name     VARCHAR(50) NOT NULL,
    record_id       UUID,
    old_data        JSONB,
    new_data        JSONB,
    ip_address      INET,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_logs_module_record ON audit_logs (module_name, record_id);
CREATE INDEX idx_audit_logs_user_id ON audit_logs (user_id);
CREATE INDEX idx_audit_logs_action ON audit_logs (action);
CREATE INDEX idx_audit_logs_created_at ON audit_logs (created_at);
CREATE INDEX idx_audit_logs_old_data_gin ON audit_logs USING GIN (old_data);
CREATE INDEX idx_audit_logs_new_data_gin ON audit_logs USING GIN (new_data);

CREATE FUNCTION trg_audit_log_generic()
RETURNS TRIGGER AS $$
DECLARE
    v_user_id UUID;
    v_action  audit_action;
    v_new_json JSONB;
    v_old_json JSONB;
BEGIN
    BEGIN
        v_user_id := NULLIF(current_setting('app.current_user_id', true), '')::UUID;
    EXCEPTION WHEN OTHERS THEN
        v_user_id := NULL;
    END;

    v_new_json := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ELSE NULL END;
    v_old_json := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) ELSE NULL END;

    IF v_user_id IS NULL AND TG_OP = 'INSERT' THEN
        IF TG_ARGV[0] = 'delivery_trips' THEN
            v_user_id := NULLIF(v_new_json->>'dispatcher_id', '')::UUID;
        ELSIF TG_ARGV[0] = 'users' THEN
            v_user_id := NULLIF(v_new_json->>'id', '')::UUID;
        ELSIF TG_ARGV[0] = 'inventory_stock_movements' THEN
            v_user_id := NULLIF(v_new_json->>'created_by', '')::UUID;
        END IF;
    ELSIF v_user_id IS NULL AND TG_OP = 'UPDATE' AND TG_ARGV[0] = 'users' THEN
        IF (v_new_json->>'approved_by') IS NOT NULL AND (v_old_json->>'approved_by') IS NULL THEN
            v_user_id := NULLIF(v_new_json->>'approved_by', '')::UUID;
        END IF;
    END IF;

    v_action := CASE TG_OP
        WHEN 'INSERT' THEN 'CREATE'
        WHEN 'UPDATE' THEN 'UPDATE'
        WHEN 'DELETE' THEN 'DELETE'
    END;

    INSERT INTO audit_logs (user_id, action, module_name, record_id, old_data, new_data)
    VALUES (
        v_user_id, v_action, TG_ARGV[0], COALESCE(NEW.id, OLD.id),
        v_old_json,
        v_new_json
    );

    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_counters AFTER INSERT OR UPDATE OR DELETE ON counters
    FOR EACH ROW EXECUTE FUNCTION trg_audit_log_generic('counters');
CREATE TRIGGER audit_log_roles AFTER INSERT OR UPDATE OR DELETE ON roles
    FOR EACH ROW EXECUTE FUNCTION trg_audit_log_generic('roles');
CREATE TRIGGER audit_log_users AFTER INSERT OR UPDATE OR DELETE ON users
    FOR EACH ROW EXECUTE FUNCTION trg_audit_log_generic('users');
CREATE TRIGGER audit_log_vehicles AFTER INSERT OR UPDATE OR DELETE ON vehicles
    FOR EACH ROW EXECUTE FUNCTION trg_audit_log_generic('vehicles');
CREATE TRIGGER audit_log_packages AFTER INSERT OR UPDATE OR DELETE ON packages
    FOR EACH ROW EXECUTE FUNCTION trg_audit_log_generic('packages');
CREATE TRIGGER audit_log_package_positions AFTER INSERT OR UPDATE OR DELETE ON package_positions
    FOR EACH ROW EXECUTE FUNCTION trg_audit_log_generic('package_positions');
CREATE TRIGGER audit_log_film_products AFTER INSERT OR UPDATE OR DELETE ON film_products
    FOR EACH ROW EXECUTE FUNCTION trg_audit_log_generic('film_products');
CREATE TRIGGER audit_log_inventory_items AFTER INSERT OR UPDATE OR DELETE ON inventory_items
    FOR EACH ROW EXECUTE FUNCTION trg_audit_log_generic('inventory_items');
CREATE TRIGGER audit_log_counter_inventory_stocks AFTER INSERT OR UPDATE OR DELETE ON counter_inventory_stocks
    FOR EACH ROW EXECUTE FUNCTION trg_audit_log_generic('counter_inventory_stocks');
CREATE TRIGGER audit_log_container_boxes AFTER INSERT OR UPDATE OR DELETE ON container_boxes
    FOR EACH ROW EXECUTE FUNCTION trg_audit_log_generic('container_boxes');
CREATE TRIGGER audit_log_fleet_vehicles AFTER INSERT OR UPDATE OR DELETE ON fleet_vehicles
    FOR EACH ROW EXECUTE FUNCTION trg_audit_log_generic('fleet_vehicles');
CREATE TRIGGER audit_log_delivery_trips AFTER INSERT OR UPDATE OR DELETE ON delivery_trips
    FOR EACH ROW EXECUTE FUNCTION trg_audit_log_generic('delivery_trips');
CREATE TRIGGER audit_log_trip_stop_box_pickups AFTER INSERT OR UPDATE OR DELETE ON trip_stop_box_pickups
    FOR EACH ROW EXECUTE FUNCTION trg_audit_log_generic('trip_stop_box_pickups');
CREATE TRIGGER audit_log_delivery_locations AFTER INSERT OR UPDATE OR DELETE ON delivery_locations
    FOR EACH ROW EXECUTE FUNCTION trg_audit_log_generic('delivery_locations');
CREATE TRIGGER audit_log_material_return_details AFTER INSERT OR UPDATE OR DELETE ON material_return_details
    FOR EACH ROW EXECUTE FUNCTION trg_audit_log_generic('material_return_details');
CREATE TRIGGER audit_log_inventory_stock_movements AFTER INSERT OR UPDATE OR DELETE ON inventory_stock_movements
    FOR EACH ROW EXECUTE FUNCTION trg_audit_log_generic('inventory_stock_movements');

CREATE FUNCTION trg_audit_log_orders()
RETURNS TRIGGER AS $$
DECLARE
    v_user_id UUID;
    v_action  audit_action;
BEGIN
    BEGIN
        v_user_id := NULLIF(current_setting('app.current_user_id', true), '')::UUID;
    EXCEPTION WHEN OTHERS THEN
        v_user_id := NULL;
    END;

    IF TG_OP = 'INSERT' THEN
        v_action := 'CREATE';
        IF v_user_id IS NULL THEN
            v_user_id := NEW.requester_id;
        END IF;
    ELSIF TG_OP = 'DELETE' THEN
        v_action := 'DELETE';
    ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
        v_action := CASE NEW.status
            WHEN 'APPROVED'      THEN 'APPROVE'
            WHEN 'REJECTED'      THEN 'REJECT'
            WHEN 'PROCESSING'    THEN 'PROCESS'
            WHEN 'READY_TO_SHIP' THEN 'VERIFY_PACKING'
            WHEN 'SCHEDULED'     THEN 'SCHEDULE'
            WHEN 'DELIVERY'      THEN 'DELIVERY'
            ELSE 'UPDATE'
        END;
    ELSE
        v_action := 'UPDATE';
    END IF;

    INSERT INTO audit_logs (user_id, action, module_name, record_id, old_data, new_data)
    VALUES (
        v_user_id, v_action, 'orders', COALESCE(NEW.id, OLD.id),
        CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) ELSE NULL END,
        CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ELSE NULL END
    );

    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_orders_status
    AFTER INSERT OR UPDATE OR DELETE ON orders
    FOR EACH ROW EXECUTE FUNCTION trg_audit_log_orders();

CREATE FUNCTION trg_audit_log_receiving()
RETURNS TRIGGER AS $$
DECLARE
    v_user_id UUID;
BEGIN
    BEGIN
        v_user_id := NULLIF(current_setting('app.current_user_id', true), '')::UUID;
    EXCEPTION WHEN OTHERS THEN
        v_user_id := NULL;
    END;

    INSERT INTO audit_logs (user_id, action, module_name, record_id, new_data)
    VALUES (v_user_id, 'RECEIVING', 'order_receivings', NEW.id, to_jsonb(NEW));

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_order_receivings
    AFTER INSERT ON order_receivings
    FOR EACH ROW EXECUTE FUNCTION trg_audit_log_receiving();

CREATE FUNCTION trg_audit_log_box_return()
RETURNS TRIGGER AS $$
DECLARE
    v_user_id UUID;
    v_action  audit_action;
BEGIN
    BEGIN
        v_user_id := NULLIF(current_setting('app.current_user_id', true), '')::UUID;
    EXCEPTION WHEN OTHERS THEN
        v_user_id := NULL;
    END;

    IF TG_OP = 'INSERT' THEN
        v_action := CASE WHEN NEW.returned_at IS NOT NULL THEN 'RETURN_BOX' ELSE 'CREATE' END;
    ELSIF NEW.returned_at IS NOT NULL AND OLD.returned_at IS NULL THEN
        v_action := 'RETURN_BOX';
    ELSIF NEW.cancelled_at IS NOT NULL AND OLD.cancelled_at IS NULL THEN
        v_action := 'CANCEL';
    ELSE
        v_action := 'UPDATE';
    END IF;

    INSERT INTO audit_logs (user_id, action, module_name, record_id, old_data, new_data)
    VALUES (
        v_user_id, v_action, 'order_box_returns', NEW.id,
        CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE NULL END,
        to_jsonb(NEW)
    );

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_order_box_returns
    AFTER INSERT OR UPDATE ON order_box_returns
    FOR EACH ROW EXECUTE FUNCTION trg_audit_log_box_return();

CREATE FUNCTION trg_audit_log_material_returns()
RETURNS TRIGGER AS $$
DECLARE
    v_user_id UUID;
    v_action  audit_action;
BEGIN
    BEGIN
        v_user_id := NULLIF(current_setting('app.current_user_id', true), '')::UUID;
    EXCEPTION WHEN OTHERS THEN
        v_user_id := NULL;
    END;

    IF TG_OP = 'INSERT' THEN
        v_action := 'CREATE';
        IF v_user_id IS NULL THEN
            v_user_id := NEW.requested_by;
        END IF;
    ELSIF TG_OP = 'DELETE' THEN
        v_action := 'DELETE';
    ELSIF NEW.status = 'RECEIVED_AT_WAREHOUSE' AND OLD.status IS DISTINCT FROM 'RECEIVED_AT_WAREHOUSE' THEN
        v_action := 'RETURN_MATERIAL';
    ELSE
        v_action := 'UPDATE';
    END IF;

    INSERT INTO audit_logs (user_id, action, module_name, record_id, old_data, new_data)
    VALUES (
        v_user_id, v_action, 'material_returns', COALESCE(NEW.id, OLD.id),
        CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) ELSE NULL END,
        CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ELSE NULL END
    );

    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_material_returns
    AFTER INSERT OR UPDATE OR DELETE ON material_returns
    FOR EACH ROW EXECUTE FUNCTION trg_audit_log_material_returns();

CREATE FUNCTION trg_audit_log_inventory_complaints()
RETURNS TRIGGER AS $$
DECLARE
    v_user_id UUID;
    v_action  audit_action;
BEGIN
    BEGIN
        v_user_id := NULLIF(current_setting('app.current_user_id', true), '')::UUID;
    EXCEPTION WHEN OTHERS THEN
        v_user_id := NULL;
    END;

    v_action := CASE WHEN TG_OP = 'INSERT' THEN 'INVENTORY_COMPLAINT' ELSE 'UPDATE' END;

    INSERT INTO audit_logs (user_id, action, module_name, record_id, old_data, new_data)
    VALUES (
        v_user_id, v_action, 'inventory_complaints', NEW.id,
        CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE NULL END,
        to_jsonb(NEW)
    );

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_inventory_complaints
    AFTER INSERT OR UPDATE ON inventory_complaints
    FOR EACH ROW EXECUTE FUNCTION trg_audit_log_inventory_complaints();

-- =====================================================================
-- 15. POSTGRESQL RPCs (Atomik + set_config('app.current_user_id', ...))
-- =====================================================================

-- 15.1 Stock Adjustment / Restock / Usage
CREATE OR REPLACE FUNCTION fn_adjust_counter_stock(
    p_counter_id    UUID,
    p_item_id       UUID,
    p_movement_type stock_movement_type,
    p_quantity      NUMERIC(12, 2),
    p_user_id       UUID,
    p_notes         TEXT DEFAULT NULL
) RETURNS JSONB AS $$
DECLARE
    v_counter_type  counter_type;
    v_delta         NUMERIC(12, 2);
    v_current_qty   NUMERIC(12, 2);
    v_new_qty       NUMERIC(12, 2);
    v_movement_id   UUID;
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    SELECT type INTO v_counter_type FROM counters WHERE id = p_counter_id AND deleted_at IS NULL;
    IF v_counter_type IS NULL THEN
        RAISE EXCEPTION 'Counter tidak ditemukan atau sudah dihapus';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM inventory_items WHERE id = p_item_id AND deleted_at IS NULL) THEN
        RAISE EXCEPTION 'Inventory item tidak ditemukan atau sudah dihapus';
    END IF;

    IF p_movement_type = 'RESTOCK_IN' THEN
        IF v_counter_type <> 'WAREHOUSE' THEN
            RAISE EXCEPTION 'RESTOCK_IN hanya boleh dilakukan untuk Counter bertipe WAREHOUSE';
        END IF;
        IF p_quantity <= 0 THEN
            RAISE EXCEPTION 'Quantity restok harus lebih besar dari 0';
        END IF;
        v_delta := p_quantity;
    ELSIF p_movement_type = 'USAGE_OUT' THEN
        IF v_counter_type <> 'PDC' THEN
            RAISE EXCEPTION 'USAGE_OUT hanya boleh dicatat pada Counter bertipe PDC';
        END IF;
        IF p_quantity <= 0 THEN
            RAISE EXCEPTION 'Quantity pemakaian harus lebih besar dari 0';
        END IF;
        v_delta := -p_quantity;
    ELSIF p_movement_type = 'ADJUSTMENT' THEN
        IF p_quantity = 0 THEN
            RAISE EXCEPTION 'quantity_delta untuk ADJUSTMENT tidak boleh 0';
        END IF;
        v_delta := p_quantity;
    ELSE
        RAISE EXCEPTION 'Movement type % tidak didukung melalui endpoint manual', p_movement_type;
    END IF;

    INSERT INTO counter_inventory_stocks (counter_id, inventory_item_id, stock_quantity)
    VALUES (p_counter_id, p_item_id, 0)
    ON CONFLICT (counter_id, inventory_item_id) DO NOTHING;

    SELECT stock_quantity INTO v_current_qty
    FROM counter_inventory_stocks
    WHERE counter_id = p_counter_id AND inventory_item_id = p_item_id
    FOR UPDATE;

    v_new_qty := v_current_qty + v_delta;
    IF v_new_qty < 0 THEN
        RAISE EXCEPTION 'Stok tidak mencukupi (tersedia: %, perubahan: %)', v_current_qty, v_delta;
    END IF;

    UPDATE counter_inventory_stocks
    SET stock_quantity = v_new_qty
    WHERE counter_id = p_counter_id AND inventory_item_id = p_item_id;

    INSERT INTO inventory_stock_movements (
        counter_id, inventory_item_id, movement_type, quantity_delta, balance_after, notes, created_by
    ) VALUES (
        p_counter_id, p_item_id, p_movement_type, v_delta, v_new_qty, p_notes, p_user_id
    ) RETURNING id INTO v_movement_id;

    RETURN jsonb_build_object(
        'movement_id', v_movement_id,
        'counter_id', p_counter_id,
        'inventory_item_id', p_item_id,
        'movement_type', p_movement_type,
        'quantity_delta', v_delta,
        'stock_quantity', v_new_qty
    );
END;
$$ LANGUAGE plpgsql;

-- 15.2 Approve Order (opsional adjust qty pra-approve; stok Warehouse dipotong saat verify READY_TO_SHIP)
CREATE OR REPLACE FUNCTION fn_approve_order(
    p_order_id              UUID,
    p_user_id               UUID,
    p_notes                 TEXT DEFAULT NULL,
    p_film_adjustments      JSONB DEFAULT '[]'::jsonb,
    p_inventory_adjustments JSONB DEFAULT '[]'::jsonb
) RETURNS JSONB AS $$
DECLARE
    v_order        orders%ROWTYPE;
    v_adj          JSONB;
    v_qty_adjusted BOOLEAN := FALSE;
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    SELECT * INTO v_order FROM orders WHERE id = p_order_id AND deleted_at IS NULL FOR UPDATE;
    IF v_order.id IS NULL THEN
        RAISE EXCEPTION 'Order tidak ditemukan';
    END IF;
    IF v_order.status <> 'PENDING' THEN
        RAISE EXCEPTION 'Hanya order berstatus PENDING yang dapat disetujui (status saat ini: %)', v_order.status;
    END IF;

    FOR v_adj IN SELECT * FROM jsonb_array_elements(COALESCE(p_film_adjustments, '[]'::jsonb))
    LOOP
        IF NULLIF(trim(COALESCE(v_adj->>'adjustment_notes', '')), '') IS NULL THEN
            RAISE EXCEPTION 'adjustment_notes wajib diisi saat menyesuaikan kuantitas item film';
        END IF;

        UPDATE order_film_details ofd
        SET total_quantity = (v_adj->>'total_quantity')::integer,
            adjustment_notes = v_adj->>'adjustment_notes'
        FROM order_film_requests ofr
        WHERE ofd.id = (v_adj->>'order_film_detail_id')::uuid
          AND ofr.id = ofd.order_film_request_id
          AND ofr.order_id = p_order_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'order_film_detail_id % tidak ditemukan pada order ini', v_adj->>'order_film_detail_id';
        END IF;
        v_qty_adjusted := TRUE;
    END LOOP;

    FOR v_adj IN SELECT * FROM jsonb_array_elements(COALESCE(p_inventory_adjustments, '[]'::jsonb))
    LOOP
        IF NULLIF(trim(COALESCE(v_adj->>'adjustment_notes', '')), '') IS NULL THEN
            RAISE EXCEPTION 'adjustment_notes wajib diisi saat menyesuaikan kuantitas item inventory';
        END IF;

        UPDATE order_inventory_details
        SET quantity = (v_adj->>'quantity')::numeric(12,2),
            adjustment_notes = v_adj->>'adjustment_notes'
        WHERE id = (v_adj->>'order_inventory_detail_id')::uuid
          AND order_id = p_order_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'order_inventory_detail_id % tidak ditemukan pada order ini', v_adj->>'order_inventory_detail_id';
        END IF;
        v_qty_adjusted := TRUE;
    END LOOP;

    UPDATE orders
    SET status = 'APPROVED',
        approved_by = p_user_id,
        approved_at = now(),
        notes = COALESCE(NULLIF(p_notes, ''), notes)
    WHERE id = p_order_id
    RETURNING * INTO v_order;

    RETURN to_jsonb(v_order) || jsonb_build_object('qty_adjusted', v_qty_adjusted);
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

-- 15.2b Update Order Inventory Items (diizinkan saat PENDING, APPROVED, atau PROCESSING)
CREATE OR REPLACE FUNCTION fn_update_order_inventory_items(
    p_order_id        UUID,
    p_user_id         UUID,
    p_inventory_items JSONB DEFAULT '[]'::jsonb
) RETURNS JSONB AS $$
DECLARE
    v_order          orders%ROWTYPE;
    v_prev_requested JSONB := '{}'::jsonb;
    v_seen_ids       UUID[] := ARRAY[]::UUID[];
    v_item           JSONB;
    v_item_id        UUID;
    v_qty            NUMERIC(12, 2);
    v_req_qty        NUMERIC(12, 2);
    v_item_active    BOOLEAN;
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    SELECT * INTO v_order FROM orders WHERE id = p_order_id AND deleted_at IS NULL FOR UPDATE;
    IF v_order.id IS NULL THEN
        RAISE EXCEPTION 'Order tidak ditemukan';
    END IF;
    IF v_order.status NOT IN ('PENDING', 'APPROVED', 'PROCESSING') THEN
        RAISE EXCEPTION 'Item inventory hanya dapat diubah saat order berstatus PENDING, APPROVED, atau PROCESSING (status saat ini: %)', v_order.status;
    END IF;

    IF jsonb_typeof(COALESCE(p_inventory_items, '[]'::jsonb)) <> 'array' THEN
        RAISE EXCEPTION 'inventory_items harus berupa array';
    END IF;

    SELECT COALESCE(jsonb_object_agg(inventory_item_id::text, req_qty), '{}'::jsonb)
    INTO v_prev_requested
    FROM (
        SELECT inventory_item_id, SUM(requested_quantity) AS req_qty
        FROM order_inventory_details
        WHERE order_id = p_order_id
        GROUP BY inventory_item_id
    ) prev;

    DELETE FROM order_inventory_details WHERE order_id = p_order_id;

    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_inventory_items, '[]'::jsonb))
    LOOP
        v_item_id := (v_item->>'inventory_item_id')::uuid;
        v_qty := (v_item->>'quantity')::numeric(12, 2);

        IF v_item_id IS NULL THEN
            RAISE EXCEPTION 'inventory_item_id wajib diisi';
        END IF;
        IF v_item_id = ANY(v_seen_ids) THEN
            RAISE EXCEPTION 'Duplikat inventory_item_id % tidak diperbolehkan', v_item_id;
        END IF;
        v_seen_ids := array_append(v_seen_ids, v_item_id);

        IF v_qty IS NULL OR v_qty <= 0 THEN
            RAISE EXCEPTION 'quantity untuk item % harus > 0', v_item_id;
        END IF;

        SELECT is_active INTO v_item_active
        FROM inventory_items
        WHERE id = v_item_id AND deleted_at IS NULL;

        IF v_item_active IS NULL OR v_item_active = FALSE THEN
            RAISE EXCEPTION 'Inventory item % tidak ditemukan atau non-aktif', v_item_id;
        END IF;

        v_req_qty := CASE
            WHEN v_order.status = 'PENDING' THEN v_qty
            ELSE COALESCE((v_prev_requested->>(v_item_id::text))::numeric(12, 2), v_qty)
        END;

        INSERT INTO order_inventory_details (order_id, inventory_item_id, requested_quantity, quantity)
        VALUES (p_order_id, v_item_id, v_req_qty, v_qty);
    END LOOP;

    RETURN to_jsonb(v_order);
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

-- 15.3 Reject, Process, Verify Packing
CREATE OR REPLACE FUNCTION fn_reject_order(
    p_order_id UUID,
    p_user_id  UUID,
    p_reason   TEXT
) RETURNS JSONB AS $$
DECLARE
    v_order orders%ROWTYPE;
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    UPDATE orders
    SET status = 'REJECTED',
        rejected_by = p_user_id,
        rejected_at = now(),
        reject_reason = p_reason
    WHERE id = p_order_id AND status = 'PENDING' AND deleted_at IS NULL
    RETURNING * INTO v_order;

    IF v_order.id IS NULL THEN
        RAISE EXCEPTION 'Order tidak ditemukan atau bukan berstatus PENDING';
    END IF;

    RETURN to_jsonb(v_order);
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_process_order(
    p_order_id UUID,
    p_user_id  UUID
) RETURNS JSONB AS $$
DECLARE
    v_order orders%ROWTYPE;
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    UPDATE orders
    SET status = 'PROCESSING',
        processed_by = p_user_id,
        processed_at = now()
    WHERE id = p_order_id AND status = 'APPROVED' AND deleted_at IS NULL
    RETURNING * INTO v_order;

    IF v_order.id IS NULL THEN
        RAISE EXCEPTION 'Pesanan hanya dapat diproses dari status APPROVED';
    END IF;

    RETURN to_jsonb(v_order);
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_verify_order_packing(
    p_order_id UUID,
    p_user_id  UUID
) RETURNS JSONB AS $$
DECLARE
    v_order        orders%ROWTYPE;
    v_unpacked     BOOLEAN;
    v_inv          RECORD;
    v_warehouse_id UUID;
    v_cur_stock    NUMERIC(12, 2);
    v_new_stock    NUMERIC(12, 2);
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    SELECT * INTO v_order FROM orders WHERE id = p_order_id AND deleted_at IS NULL FOR UPDATE;
    IF v_order.id IS NULL THEN
        RAISE EXCEPTION 'Order tidak ditemukan';
    END IF;
    IF v_order.status <> 'PROCESSING' THEN
        RAISE EXCEPTION 'Verifikasi packing hanya dapat dilakukan saat status PROCESSING (saat ini: %)', v_order.status;
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM order_film_details ofd
        JOIN order_film_requests ofr ON ofr.id = ofd.order_film_request_id
        WHERE ofr.order_id = p_order_id
          AND COALESCE((
              SELECT SUM(obc.quantity)
              FROM order_box_contents obc
              WHERE obc.order_film_detail_id = ofd.id
          ), 0) < ofd.total_quantity
    ) INTO v_unpacked;

    IF v_unpacked THEN
        RAISE EXCEPTION 'Seluruh item film harus 100%% ter-pack ke dalam Container Box sebelum verifikasi READY_TO_SHIP';
    END IF;

    SELECT id INTO v_warehouse_id FROM counters WHERE type = 'WAREHOUSE' AND deleted_at IS NULL LIMIT 1;

    FOR v_inv IN
        SELECT inventory_item_id, SUM(quantity) AS total_qty
        FROM order_inventory_details
        WHERE order_id = p_order_id
        GROUP BY inventory_item_id
        ORDER BY inventory_item_id
    LOOP
        IF v_warehouse_id IS NULL THEN
            RAISE EXCEPTION 'Counter WAREHOUSE aktif tidak ditemukan untuk pemotongan stok inventory';
        END IF;

        INSERT INTO counter_inventory_stocks (counter_id, inventory_item_id, stock_quantity)
        VALUES (v_warehouse_id, v_inv.inventory_item_id, 0)
        ON CONFLICT (counter_id, inventory_item_id) DO NOTHING;

        SELECT stock_quantity INTO v_cur_stock
        FROM counter_inventory_stocks
        WHERE counter_id = v_warehouse_id AND inventory_item_id = v_inv.inventory_item_id
        FOR UPDATE;

        v_new_stock := v_cur_stock - v_inv.total_qty;
        IF v_new_stock < 0 THEN
            RAISE EXCEPTION 'Stok inventory Warehouse tidak mencukupi untuk item % (tersedia: %, diminta: %)',
                v_inv.inventory_item_id, v_cur_stock, v_inv.total_qty;
        END IF;

        UPDATE counter_inventory_stocks
        SET stock_quantity = v_new_stock
        WHERE counter_id = v_warehouse_id AND inventory_item_id = v_inv.inventory_item_id;

        INSERT INTO inventory_stock_movements (
            counter_id, inventory_item_id, movement_type, quantity_delta, balance_after, order_id, notes, created_by
        ) VALUES (
            v_warehouse_id, v_inv.inventory_item_id, 'ORDER_OUT', -v_inv.total_qty, v_new_stock, p_order_id,
            'Pemotongan stok Warehouse saat Order diverifikasi READY_TO_SHIP', p_user_id
        );
    END LOOP;

    UPDATE orders
    SET status = 'READY_TO_SHIP',
        verified_by = p_user_id,
        verified_at = now()
    WHERE id = p_order_id
    RETURNING * INTO v_order;

    RETURN to_jsonb(v_order);
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

-- 15.4 Assign & Unassign Container Box
CREATE OR REPLACE FUNCTION fn_assign_box_to_order(
    p_order_id UUID,
    p_box_id   UUID,
    p_user_id  UUID
) RETURNS JSONB AS $$
DECLARE
    v_status order_status;
    v_usage  order_box_usages%ROWTYPE;
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    SELECT status INTO v_status FROM orders WHERE id = p_order_id AND deleted_at IS NULL;
    IF v_status IS NULL THEN
        RAISE EXCEPTION 'Order tidak ditemukan';
    END IF;
    IF v_status <> 'PROCESSING' THEN
        RAISE EXCEPTION 'Order harus dalam status PROCESSING untuk alokasi box';
    END IF;

    INSERT INTO order_box_usages (order_id, container_box_id)
    VALUES (p_order_id, p_box_id)
    RETURNING * INTO v_usage;

    RETURN to_jsonb(v_usage);
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_unassign_box_from_order(
    p_order_id     UUID,
    p_box_usage_id UUID,
    p_user_id      UUID
) RETURNS VOID AS $$
DECLARE
    v_status       order_status;
    v_box_id       UUID;
    v_old_status   box_status;
    v_old_counter  UUID;
    v_warehouse_id UUID;
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    SELECT status INTO v_status FROM orders WHERE id = p_order_id AND deleted_at IS NULL;
    IF v_status IS NULL THEN
        RAISE EXCEPTION 'Order tidak ditemukan';
    END IF;
    IF v_status <> 'PROCESSING' THEN
        RAISE EXCEPTION 'Container box hanya dapat dilepas saat pesanan dalam status PROCESSING (status saat ini: %)', v_status;
    END IF;

    SELECT container_box_id INTO v_box_id
    FROM order_box_usages
    WHERE id = p_box_usage_id AND order_id = p_order_id;

    IF v_box_id IS NULL THEN
        RAISE EXCEPTION 'Data alokasi box tidak ditemukan';
    END IF;

    SELECT status, current_counter_id INTO v_old_status, v_old_counter
    FROM container_boxes WHERE id = v_box_id FOR UPDATE;

    SELECT id INTO v_warehouse_id
    FROM counters WHERE type = 'WAREHOUSE' AND deleted_at IS NULL LIMIT 1;

    DELETE FROM order_box_contents WHERE order_box_usage_id = p_box_usage_id;
    DELETE FROM order_box_usages WHERE id = p_box_usage_id AND order_id = p_order_id;

    UPDATE container_boxes
    SET status = 'AVAILABLE', current_counter_id = v_warehouse_id
    WHERE id = v_box_id;

    PERFORM fn_record_box_movement(
        v_box_id, v_old_status, 'AVAILABLE',
        v_old_counter, v_warehouse_id,
        p_order_id, NULL, 'Box dilepas dari pesanan oleh Warehouse Staff'
    );
END;
$$ LANGUAGE plpgsql;

-- 15.5 Delivery Trip Start & Unassign Order
CREATE OR REPLACE FUNCTION fn_start_delivery_trip(
    p_trip_id UUID,
    p_user_id UUID DEFAULT NULL
) RETURNS VOID AS $$
DECLARE
    v_trip delivery_trips%ROWTYPE;
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    SELECT * INTO v_trip FROM delivery_trips WHERE id = p_trip_id AND deleted_at IS NULL FOR UPDATE;
    IF v_trip.id IS NULL THEN
        RAISE EXCEPTION 'Delivery Trip tidak ditemukan';
    END IF;
    IF v_trip.status <> 'PLANNED' THEN
        RAISE EXCEPTION 'Trip hanya bisa dimulai dari status PLANNED (status saat ini: %)', v_trip.status;
    END IF;

    IF EXISTS (
        SELECT 1 FROM delivery_trips
        WHERE driver_id = v_trip.driver_id
          AND status = 'ONGOING'
          AND id <> p_trip_id
          AND deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Driver masih memiliki trip ONGOING yang belum selesai';
    END IF;

    IF EXISTS (
        SELECT 1 FROM delivery_trips
        WHERE fleet_vehicle_id = v_trip.fleet_vehicle_id
          AND status = 'ONGOING'
          AND id <> p_trip_id
          AND deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Armada masih digunakan pada trip ONGOING lain';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM trip_stops WHERE trip_id = p_trip_id) THEN
        RAISE EXCEPTION 'Trip harus memiliki minimal 1 stop tujuan';
    END IF;

    IF EXISTS (
        SELECT 1 FROM trip_stops ts
        WHERE ts.trip_id = p_trip_id
          AND NOT EXISTS (
              SELECT 1 FROM trip_stop_orders tso
              WHERE tso.trip_stop_id = ts.id AND tso.deleted_at IS NULL
          )
    ) THEN
        RAISE EXCEPTION 'Setiap stop pada trip wajib memiliki minimal 1 Order sebelum trip dimulai';
    END IF;

    UPDATE delivery_trips SET status = 'ONGOING' WHERE id = p_trip_id;

    UPDATE orders
    SET status = 'DELIVERY'
    WHERE id IN (
        SELECT tso.order_id
        FROM trip_stop_orders tso
        JOIN trip_stops ts ON ts.id = tso.trip_stop_id
        WHERE ts.trip_id = p_trip_id AND tso.deleted_at IS NULL
    )
    AND status = 'SCHEDULED';
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_unassign_order_from_stop(
    p_stop_id  UUID,
    p_order_id UUID,
    p_user_id  UUID
) RETURNS VOID AS $$
DECLARE
    v_trip_status trip_status;
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    SELECT dt.status INTO v_trip_status
    FROM trip_stops ts
    JOIN delivery_trips dt ON dt.id = ts.trip_id
    WHERE ts.id = p_stop_id AND dt.deleted_at IS NULL;

    IF v_trip_status IS NULL THEN
        RAISE EXCEPTION 'Trip stop tidak ditemukan';
    END IF;
    IF v_trip_status <> 'PLANNED' THEN
        RAISE EXCEPTION 'Order hanya dapat dilepas saat Trip masih berstatus PLANNED';
    END IF;

    UPDATE trip_stop_orders
    SET deleted_at = now()
    WHERE trip_stop_id = p_stop_id
      AND order_id = p_order_id
      AND deleted_at IS NULL;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order tidak ditemukan pada Trip Stop ini';
    END IF;

    UPDATE orders SET status = 'READY_TO_SHIP' WHERE id = p_order_id AND status = 'SCHEDULED';
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_assign_order_to_stop(
    p_stop_id  UUID,
    p_order_id UUID,
    p_user_id  UUID
) RETURNS JSONB AS $$
DECLARE
    v_trip_status trip_status;
    v_order       orders%ROWTYPE;
    v_tso         trip_stop_orders%ROWTYPE;
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    SELECT dt.status INTO v_trip_status
    FROM trip_stops ts
    JOIN delivery_trips dt ON dt.id = ts.trip_id
    WHERE ts.id = p_stop_id AND dt.deleted_at IS NULL;

    IF v_trip_status IS NULL THEN
        RAISE EXCEPTION 'Trip stop tidak ditemukan';
    END IF;
    IF v_trip_status <> 'PLANNED' THEN
        RAISE EXCEPTION 'Order hanya dapat dijadwalkan ke trip berstatus PLANNED';
    END IF;

    SELECT * INTO v_order FROM orders WHERE id = p_order_id AND deleted_at IS NULL FOR UPDATE;
    IF v_order.id IS NULL THEN
        RAISE EXCEPTION 'Order tidak ditemukan';
    END IF;
    IF v_order.status <> 'READY_TO_SHIP' THEN
        RAISE EXCEPTION 'Order harus berstatus READY_TO_SHIP untuk dijadwalkan (status saat ini: %)', v_order.status;
    END IF;

    INSERT INTO trip_stop_orders (trip_stop_id, order_id)
    VALUES (p_stop_id, p_order_id)
    RETURNING * INTO v_tso;

    UPDATE orders SET status = 'SCHEDULED' WHERE id = p_order_id;

    RETURN to_jsonb(v_tso);
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_cancel_delivery_trip(
    p_trip_id UUID,
    p_user_id UUID
) RETURNS JSONB AS $$
DECLARE
    v_trip delivery_trips%ROWTYPE;
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    SELECT * INTO v_trip FROM delivery_trips WHERE id = p_trip_id AND deleted_at IS NULL FOR UPDATE;
    IF v_trip.id IS NULL THEN
        RAISE EXCEPTION 'Delivery Trip tidak ditemukan';
    END IF;
    IF v_trip.status <> 'PLANNED' THEN
        RAISE EXCEPTION 'Hanya trip berstatus PLANNED yang dapat dibatalkan';
    END IF;

    UPDATE delivery_trips
    SET status = 'CANCELLED'
    WHERE id = p_trip_id
    RETURNING * INTO v_trip;

    RETURN to_jsonb(v_trip);
END;
$$ LANGUAGE plpgsql;

-- 15.6 Receiving (1x final, foto wajib jika PARTIAL_DELIVERED, tambah stok PDC)
CREATE OR REPLACE FUNCTION fn_create_receiving(
    p_order_id      UUID,
    p_user_id       UUID,
    p_notes         TEXT DEFAULT NULL,
    p_film_details  JSONB DEFAULT '[]'::jsonb,
    p_attachments   JSONB DEFAULT '[]'::jsonb
) RETURNS JSONB AS $$
DECLARE
    v_order        orders%ROWTYPE;
    v_receiving_id UUID;
    v_final_status receiving_status;
    v_fd           JSONB;
    v_att          JSONB;
    v_inv          RECORD;
    v_cur_stock    NUMERIC(12, 2);
    v_new_stock    NUMERIC(12, 2);
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    SELECT * INTO v_order FROM orders WHERE id = p_order_id AND deleted_at IS NULL FOR UPDATE;
    IF v_order.id IS NULL THEN
        RAISE EXCEPTION 'Order tidak ditemukan';
    END IF;
    IF v_order.status <> 'DELIVERY' THEN
        RAISE EXCEPTION 'Order harus berstatus DELIVERY untuk konfirmasi penerimaan (status saat ini: %)', v_order.status;
    END IF;

    INSERT INTO order_receivings (order_id, receiver_id, status, notes, received_at)
    VALUES (p_order_id, p_user_id, 'PARTIAL_DELIVERED', p_notes, now())
    RETURNING id INTO v_receiving_id;

    FOR v_fd IN SELECT * FROM jsonb_array_elements(COALESCE(p_film_details, '[]'::jsonb))
    LOOP
        INSERT INTO order_receiving_film_details (
            order_receiving_id, order_film_detail_id, quantity_received, notes
        ) VALUES (
            v_receiving_id,
            (v_fd->>'order_film_detail_id')::uuid,
            (v_fd->>'quantity_received')::integer,
            v_fd->>'notes'
        );
    END LOOP;

    -- Inventory selalu diterima penuh pada saat receiving; kekurangan/kerusakan melalui inventory_complaints
    FOR v_inv IN
        SELECT id, inventory_item_id, quantity
        FROM order_inventory_details
        WHERE order_id = p_order_id
    LOOP
        INSERT INTO order_receiving_inventory_details (
            order_receiving_id, order_inventory_detail_id, quantity_received
        ) VALUES (
            v_receiving_id, v_inv.id, v_inv.quantity
        );

        INSERT INTO counter_inventory_stocks (counter_id, inventory_item_id, stock_quantity)
        VALUES (v_order.counter_id, v_inv.inventory_item_id, 0)
        ON CONFLICT (counter_id, inventory_item_id) DO NOTHING;

        SELECT stock_quantity INTO v_cur_stock
        FROM counter_inventory_stocks
        WHERE counter_id = v_order.counter_id AND inventory_item_id = v_inv.inventory_item_id
        FOR UPDATE;

        v_new_stock := v_cur_stock + v_inv.quantity;

        UPDATE counter_inventory_stocks
        SET stock_quantity = v_new_stock
        WHERE counter_id = v_order.counter_id AND inventory_item_id = v_inv.inventory_item_id;

        INSERT INTO inventory_stock_movements (
            counter_id, inventory_item_id, movement_type, quantity_delta, balance_after, order_id, notes, created_by
        ) VALUES (
            v_order.counter_id, v_inv.inventory_item_id, 'ORDER_IN', v_inv.quantity, v_new_stock, p_order_id,
            'Penambahan stok PDC saat konfirmasi penerimaan Order', p_user_id
        );
    END LOOP;

    SELECT status INTO v_final_status FROM order_receivings WHERE id = v_receiving_id;

    IF v_final_status = 'PARTIAL_DELIVERED'
       AND jsonb_array_length(COALESCE(p_attachments, '[]'::jsonb)) = 0 THEN
        RAISE EXCEPTION 'Lampiran foto bukti wajib disertakan saat penerimaan berstatus PARTIAL_DELIVERED';
    END IF;

    FOR v_att IN SELECT * FROM jsonb_array_elements(COALESCE(p_attachments, '[]'::jsonb))
    LOOP
        INSERT INTO attachments (
            module_name, record_id, storage_path, file_url, file_name, uploaded_by
        ) VALUES (
            'order_receivings',
            v_receiving_id,
            COALESCE(v_att->>'path', ''),
            v_att->>'file_url',
            v_att->>'file_name',
            p_user_id
        );
    END LOOP;

    UPDATE orders SET status = v_final_status::text::order_status WHERE id = p_order_id;

    RETURN jsonb_build_object(
        'receiving_id', v_receiving_id,
        'order_id', p_order_id,
        'status', v_final_status
    );
END;
$$ LANGUAGE plpgsql;

-- 15.7 Box Return Batch, Cancel, Pickup Batch, Verify, & Admin Manual Box Update
CREATE OR REPLACE FUNCTION fn_register_box_returns_batch(
    p_counter_id UUID,
    p_box_ids    UUID[],
    p_user_id    UUID
) RETURNS JSONB AS $$
DECLARE
    v_box_id  UUID;
    v_ret_id  UUID;
    v_results JSONB := '[]'::jsonb;
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    IF p_box_ids IS NULL OR array_length(p_box_ids, 1) IS NULL THEN
        RAISE EXCEPTION 'Minimal 1 container_box_id harus disertakan';
    END IF;

    FOREACH v_box_id IN ARRAY p_box_ids
    LOOP
        IF EXISTS (
            SELECT 1
            FROM material_return_boxes mrb
            JOIN material_returns mr ON mr.id = mrb.material_return_id
            WHERE mrb.container_box_id = v_box_id
              AND mr.status IN ('PENDING', 'IN_TRANSIT')
        ) THEN
            RAISE EXCEPTION 'Container Box % sedang dipakai oleh Material Return aktif', v_box_id;
        END IF;

        INSERT INTO order_box_returns (counter_id, container_box_id, order_id, registered_by)
        VALUES (p_counter_id, v_box_id, NULL, p_user_id)
        RETURNING id INTO v_ret_id;

        v_results := v_results || jsonb_build_object('id', v_ret_id, 'container_box_id', v_box_id);
    END LOOP;

    RETURN v_results;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_cancel_box_return(
    p_return_id UUID,
    p_user_id   UUID
) RETURNS JSONB AS $$
DECLARE
    v_ret order_box_returns%ROWTYPE;
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    SELECT * INTO v_ret FROM order_box_returns WHERE id = p_return_id FOR UPDATE;
    IF v_ret.id IS NULL THEN
        RAISE EXCEPTION 'Data box return tidak ditemukan';
    END IF;
    IF v_ret.returned_at IS NOT NULL THEN
        RAISE EXCEPTION 'Box return sudah RETURNED, tidak dapat dibatalkan';
    END IF;
    IF v_ret.cancelled_at IS NOT NULL THEN
        RAISE EXCEPTION 'Box return sudah dibatalkan sebelumnya';
    END IF;
    IF EXISTS (
        SELECT 1 FROM trip_stop_box_pickups
        WHERE order_box_return_id = p_return_id AND deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Box return sudah di-pickup Driver, tidak dapat dibatalkan';
    END IF;

    UPDATE order_box_returns
    SET cancelled_at = now(), cancelled_by = p_user_id
    WHERE id = p_return_id
    RETURNING * INTO v_ret;

    RETURN to_jsonb(v_ret);
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_pickup_box_returns_batch(
    p_stop_id    UUID,
    p_return_ids UUID[],
    p_user_id    UUID
) RETURNS JSONB AS $$
DECLARE
    v_trip_status trip_status;
    v_ret_id      UUID;
    v_pickup      trip_stop_box_pickups%ROWTYPE;
    v_results     JSONB := '[]'::jsonb;
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    IF p_return_ids IS NULL OR array_length(p_return_ids, 1) IS NULL THEN
        RAISE EXCEPTION 'Minimal 1 order_box_return_id harus disertakan';
    END IF;

    SELECT dt.status INTO v_trip_status
    FROM trip_stops ts
    JOIN delivery_trips dt ON dt.id = ts.trip_id
    WHERE ts.id = p_stop_id AND dt.deleted_at IS NULL;

    IF v_trip_status IS NULL THEN
        RAISE EXCEPTION 'Trip stop tidak ditemukan';
    END IF;
    IF v_trip_status IN ('CANCELLED', 'COMPLETED') THEN
        RAISE EXCEPTION 'Tidak dapat pickup box pada trip berstatus %', v_trip_status;
    END IF;

    FOREACH v_ret_id IN ARRAY p_return_ids
    LOOP
        INSERT INTO trip_stop_box_pickups (trip_stop_id, order_box_return_id, is_picked_up, picked_up_at)
        VALUES (p_stop_id, v_ret_id, TRUE, now())
        RETURNING * INTO v_pickup;

        v_results := v_results || to_jsonb(v_pickup);
    END LOOP;

    RETURN v_results;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_verify_box_return(
    p_return_id UUID,
    p_user_id   UUID
) RETURNS JSONB AS $$
DECLARE
    v_ret order_box_returns%ROWTYPE;
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    SELECT * INTO v_ret FROM order_box_returns WHERE id = p_return_id FOR UPDATE;
    IF v_ret.id IS NULL THEN
        RAISE EXCEPTION 'Data retur box tidak ditemukan';
    END IF;
    IF v_ret.returned_at IS NOT NULL THEN
        RAISE EXCEPTION 'Box retur sudah pernah diverifikasi sebelumnya';
    END IF;
    IF v_ret.cancelled_at IS NOT NULL THEN
        RAISE EXCEPTION 'Box retur sudah dibatalkan, tidak dapat diverifikasi';
    END IF;

    UPDATE order_box_returns
    SET returned_at = now()
    WHERE id = p_return_id
    RETURNING * INTO v_ret;

    RETURN to_jsonb(v_ret);
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_admin_update_box_status(
    p_box_id         UUID,
    p_new_status     box_status,
    p_new_counter_id UUID DEFAULT NULL,
    p_notes          TEXT DEFAULT NULL,
    p_user_id        UUID DEFAULT NULL
) RETURNS VOID AS $$
DECLARE
    v_old_status  box_status;
    v_old_counter UUID;
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    SELECT status, current_counter_id INTO v_old_status, v_old_counter
    FROM container_boxes WHERE id = p_box_id AND deleted_at IS NULL
    FOR UPDATE;

    IF v_old_status IS NULL THEN
        RAISE EXCEPTION 'Container Box tidak ditemukan';
    END IF;

    UPDATE container_boxes
    SET status = p_new_status,
        current_counter_id = COALESCE(p_new_counter_id, current_counter_id)
    WHERE id = p_box_id;

    PERFORM fn_record_box_movement(
        p_box_id, v_old_status, p_new_status,
        v_old_counter, COALESCE(p_new_counter_id, v_old_counter),
        NULL, NULL, COALESCE(p_notes, 'Perubahan status manual oleh Admin/Warehouse Staff')
    );
END;
$$ LANGUAGE plpgsql;

-- 15.8 Material Returns RPCs
CREATE OR REPLACE FUNCTION fn_create_material_return(
    p_counter_id  UUID,
    p_user_id     UUID,
    p_notes       TEXT DEFAULT NULL,
    p_details     JSONB DEFAULT '[]'::jsonb,
    p_box_ids     UUID[] DEFAULT '{}'::uuid[],
    p_attachments JSONB DEFAULT '[]'::jsonb
) RETURNS JSONB AS $$
DECLARE
    v_counter_code VARCHAR(30);
    v_return_num   VARCHAR(40);
    v_return_id    UUID;
    v_d            JSONB;
    v_box_id       UUID;
    v_att          JSONB;
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    IF jsonb_array_length(COALESCE(p_details, '[]'::jsonb)) = 0 THEN
        RAISE EXCEPTION 'Minimal 1 detail item film retur wajib diisi';
    END IF;
    IF jsonb_array_length(COALESCE(p_attachments, '[]'::jsonb)) = 0 THEN
        RAISE EXCEPTION 'Lampiran foto bukti wajib disertakan saat pengajuan Material Return';
    END IF;

    SELECT code INTO v_counter_code FROM counters WHERE id = p_counter_id AND deleted_at IS NULL;
    IF v_counter_code IS NULL THEN
        RAISE EXCEPTION 'Counter tidak ditemukan';
    END IF;

    v_return_num := fn_next_document_number('RET', p_counter_id, v_counter_code);

    INSERT INTO material_returns (return_number, counter_id, requested_by, status, notes)
    VALUES (v_return_num, p_counter_id, p_user_id, 'PENDING', p_notes)
    RETURNING id INTO v_return_id;

    FOR v_d IN SELECT * FROM jsonb_array_elements(p_details)
    LOOP
        INSERT INTO material_return_details (
            material_return_id, order_film_detail_id, order_receiving_film_detail_id, quantity, reason
        ) VALUES (
            v_return_id,
            (v_d->>'order_film_detail_id')::uuid,
            NULLIF(v_d->>'order_receiving_film_detail_id', '')::uuid,
            (v_d->>'quantity')::integer,
            (v_d->>'reason')::return_reason
        );
    END LOOP;

    IF p_box_ids IS NOT NULL AND array_length(p_box_ids, 1) IS NOT NULL THEN
        FOREACH v_box_id IN ARRAY p_box_ids
        LOOP
            INSERT INTO material_return_boxes (material_return_id, container_box_id)
            VALUES (v_return_id, v_box_id);
        END LOOP;
    END IF;

    FOR v_att IN SELECT * FROM jsonb_array_elements(p_attachments)
    LOOP
        INSERT INTO attachments (
            module_name, record_id, storage_path, file_url, file_name, uploaded_by
        ) VALUES (
            'material_returns',
            v_return_id,
            COALESCE(v_att->>'path', ''),
            v_att->>'file_url',
            v_att->>'file_name',
            p_user_id
        );
    END LOOP;

    RETURN jsonb_build_object('id', v_return_id, 'return_number', v_return_num, 'status', 'PENDING');
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_pickup_material_returns_batch(
    p_stop_id    UUID,
    p_return_ids UUID[],
    p_user_id    UUID
) RETURNS JSONB AS $$
DECLARE
    v_trip_status trip_status;
    v_ret_id      UUID;
    v_row         trip_stop_material_returns%ROWTYPE;
    v_results     JSONB := '[]'::jsonb;
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    SELECT dt.status INTO v_trip_status
    FROM trip_stops ts
    JOIN delivery_trips dt ON dt.id = ts.trip_id
    WHERE ts.id = p_stop_id AND dt.deleted_at IS NULL;

    IF v_trip_status IS NULL THEN
        RAISE EXCEPTION 'Trip stop tidak ditemukan';
    END IF;
    IF v_trip_status IN ('CANCELLED', 'COMPLETED') THEN
        RAISE EXCEPTION 'Tidak dapat pickup material return pada trip berstatus %', v_trip_status;
    END IF;

    FOREACH v_ret_id IN ARRAY p_return_ids
    LOOP
        INSERT INTO trip_stop_material_returns (trip_stop_id, material_return_id)
        VALUES (p_stop_id, v_ret_id)
        RETURNING * INTO v_row;

        v_results := v_results || to_jsonb(v_row);
    END LOOP;

    RETURN v_results;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_confirm_material_return_received(
    p_return_id UUID,
    p_user_id   UUID
) RETURNS JSONB AS $$
DECLARE
    v_mr material_returns%ROWTYPE;
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    SELECT * INTO v_mr FROM material_returns WHERE id = p_return_id FOR UPDATE;
    IF v_mr.id IS NULL THEN
        RAISE EXCEPTION 'Material return tidak ditemukan';
    END IF;
    IF v_mr.status = 'RECEIVED_AT_WAREHOUSE' THEN
        RAISE EXCEPTION 'Material return sudah dikonfirmasi diterima di Warehouse';
    END IF;

    UPDATE material_returns
    SET confirmed_by = p_user_id, confirmed_at = now()
    WHERE id = p_return_id
    RETURNING * INTO v_mr;

    RETURN to_jsonb(v_mr);
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_resolve_material_return(
    p_return_id UUID,
    p_user_id   UUID,
    p_decisions JSONB
) RETURNS JSONB AS $$
DECLARE
    v_mr                 material_returns%ROWTYPE;
    v_counter_code       VARCHAR(30);
    v_dec                JSONB;
    v_detail             material_return_details%ROWTYPE;
    v_res_status         return_resolution_status;
    v_orig_order_id      UUID;
    v_orig_package_id    UUID;
    v_orig_pos_id        UUID;
    v_rep_order_id       UUID := NULL;
    v_rep_order_num      VARCHAR(40);
    v_req_id             UUID;
    v_has_replace        BOOLEAN := FALSE;
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    SELECT * INTO v_mr FROM material_returns WHERE id = p_return_id FOR UPDATE;
    IF v_mr.id IS NULL THEN
        RAISE EXCEPTION 'Material return tidak ditemukan';
    END IF;
    IF v_mr.status <> 'RECEIVED_AT_WAREHOUSE' THEN
        RAISE EXCEPTION 'Resolusi hanya bisa diberikan setelah Material Return berstatus RECEIVED_AT_WAREHOUSE';
    END IF;

    FOR v_dec IN SELECT * FROM jsonb_array_elements(COALESCE(p_decisions, '[]'::jsonb))
    LOOP
        v_res_status := (v_dec->>'resolution_status')::return_resolution_status;
        IF v_res_status = 'PENDING_DECISION' THEN
            RAISE EXCEPTION 'resolution_status keputusan harus WILL_REPLACE atau NO_REPLACE';
        END IF;

        SELECT * INTO v_detail FROM material_return_details
        WHERE id = (v_dec->>'material_return_detail_id')::uuid
          AND material_return_id = p_return_id
        FOR UPDATE;

        IF v_detail.id IS NULL THEN
            RAISE EXCEPTION 'Detail material return tidak ditemukan';
        END IF;

        UPDATE material_return_details
        SET resolution_status = v_res_status
        WHERE id = v_detail.id;

        IF v_res_status = 'WILL_REPLACE' THEN
            v_has_replace := TRUE;
        END IF;
    END LOOP;

    IF v_has_replace THEN
        SELECT code INTO v_counter_code FROM counters WHERE id = v_mr.counter_id;
        v_rep_order_num := fn_next_document_number('ORD', v_mr.counter_id, v_counter_code);

        SELECT ofr.order_id INTO v_orig_order_id
        FROM material_return_details mrd
        JOIN order_film_details ofd ON ofd.id = mrd.order_film_detail_id
        JOIN order_film_requests ofr ON ofr.id = ofd.order_film_request_id
        WHERE mrd.material_return_id = p_return_id AND mrd.resolution_status = 'WILL_REPLACE'
        LIMIT 1;

        INSERT INTO orders (
            order_number, counter_id, requester_id, order_type, status,
            notes, parent_order_id, approved_by, approved_at
        ) VALUES (
            v_rep_order_num, v_mr.counter_id, v_mr.requested_by, 'REPLACEMENT', 'APPROVED',
            'Replacement Order otomatis dari Material Return ' || v_mr.return_number,
            v_orig_order_id, p_user_id, now()
        ) RETURNING id INTO v_rep_order_id;

        FOR v_detail IN
            SELECT * FROM material_return_details
            WHERE material_return_id = p_return_id
              AND resolution_status = 'WILL_REPLACE'
              AND replacement_order_id IS NULL
        LOOP
            SELECT ofr.package_id, ofd.package_position_id
            INTO v_orig_package_id, v_orig_pos_id
            FROM order_film_details ofd
            JOIN order_film_requests ofr ON ofr.id = ofd.order_film_request_id
            WHERE ofd.id = v_detail.order_film_detail_id;

            SELECT id INTO v_req_id FROM order_film_requests
            WHERE order_id = v_rep_order_id AND package_id = v_orig_package_id LIMIT 1;

            IF v_req_id IS NULL THEN
                INSERT INTO order_film_requests (order_id, package_id, unit_quantity)
                VALUES (v_rep_order_id, v_orig_package_id, 1)
                RETURNING id INTO v_req_id;
            END IF;

            INSERT INTO order_film_details (
                order_film_request_id, package_position_id, requested_quantity, total_quantity
            ) VALUES (
                v_req_id, v_orig_pos_id, v_detail.quantity, v_detail.quantity
            );

            UPDATE material_return_details
            SET replacement_order_id = v_rep_order_id
            WHERE id = v_detail.id;
        END LOOP;
    END IF;

    RETURN jsonb_build_object(
        'material_return_id', p_return_id,
        'replacement_order_id', v_rep_order_id
    );
END;
$$ LANGUAGE plpgsql;

-- 15.9 Inventory Complaints RPCs
CREATE OR REPLACE FUNCTION fn_create_inventory_complaint(
    p_order_id     UUID,
    p_detail_id    UUID,
    p_user_id      UUID,
    p_qty          NUMERIC(12, 2),
    p_reason       VARCHAR(100),
    p_notes        TEXT DEFAULT NULL,
    p_attachments  JSONB DEFAULT '[]'::jsonb
) RETURNS JSONB AS $$
DECLARE
    v_order          orders%ROWTYPE;
    v_inv            order_inventory_details%ROWTYPE;
    v_counter_code   VARCHAR(30);
    v_complaint_num  VARCHAR(40);
    v_complaint_id   UUID;
    v_att            JSONB;
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    IF jsonb_array_length(COALESCE(p_attachments, '[]'::jsonb)) = 0 THEN
        RAISE EXCEPTION 'Lampiran foto bukti wajib disertakan saat pengajuan Inventory Complaint';
    END IF;

    SELECT * INTO v_order FROM orders WHERE id = p_order_id AND deleted_at IS NULL;
    IF v_order.id IS NULL THEN
        RAISE EXCEPTION 'Order tidak ditemukan';
    END IF;
    IF v_order.status NOT IN ('DELIVERED', 'PARTIAL_DELIVERED') THEN
        RAISE EXCEPTION 'Komplain inventory hanya dapat dibuat setelah Order diterima';
    END IF;

    SELECT * INTO v_inv FROM order_inventory_details WHERE id = p_detail_id AND order_id = p_order_id;
    IF v_inv.id IS NULL THEN
        RAISE EXCEPTION 'Detail item inventory tidak ditemukan pada order ini';
    END IF;
    IF p_qty > v_inv.quantity THEN
        RAISE EXCEPTION 'quantity_affected (%) melebihi quantity order (%)', p_qty, v_inv.quantity;
    END IF;

    SELECT code INTO v_counter_code FROM counters WHERE id = v_order.counter_id;
    v_complaint_num := fn_next_document_number('CMP', v_order.counter_id, v_counter_code);

    INSERT INTO inventory_complaints (
        complaint_number, order_id, order_inventory_detail_id, counter_id,
        requested_by, quantity_affected, reason, notes, status
    ) VALUES (
        v_complaint_num, p_order_id, p_detail_id, v_order.counter_id,
        p_user_id, p_qty, p_reason, p_notes, 'PENDING'
    ) RETURNING id INTO v_complaint_id;

    FOR v_att IN SELECT * FROM jsonb_array_elements(p_attachments)
    LOOP
        INSERT INTO attachments (
            module_name, record_id, storage_path, file_url, file_name, uploaded_by
        ) VALUES (
            'inventory_complaints',
            v_complaint_id,
            COALESCE(v_att->>'path', ''),
            v_att->>'file_url',
            v_att->>'file_name',
            p_user_id
        );
    END LOOP;

    RETURN jsonb_build_object(
        'id', v_complaint_id,
        'complaint_number', v_complaint_num,
        'counter_id', v_order.counter_id,
        'status', 'PENDING'
    );
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_resolve_inventory_complaint(
    p_complaint_id UUID,
    p_user_id      UUID,
    p_status       complaint_status,
    p_notes        TEXT
) RETURNS JSONB AS $$
DECLARE
    v_cmp           inventory_complaints%ROWTYPE;
    v_inv           order_inventory_details%ROWTYPE;
    v_counter_code  VARCHAR(30);
    v_rep_order_num VARCHAR(40);
    v_rep_order_id  UUID := NULL;
BEGIN
    PERFORM set_config('app.current_user_id', COALESCE(p_user_id::text, ''), true);

    IF p_status = 'PENDING' THEN
        RAISE EXCEPTION 'Status resolusi harus WILL_REPLACE, STOCK_ADJUSTMENT, atau REJECTED';
    END IF;

    SELECT * INTO v_cmp FROM inventory_complaints WHERE id = p_complaint_id FOR UPDATE;
    IF v_cmp.id IS NULL THEN
        RAISE EXCEPTION 'Inventory complaint tidak ditemukan';
    END IF;
    IF v_cmp.status <> 'PENDING' THEN
        RAISE EXCEPTION 'Inventory complaint sudah diselesaikan sebelumnya';
    END IF;

    IF p_status = 'WILL_REPLACE' THEN
        SELECT * INTO v_inv FROM order_inventory_details WHERE id = v_cmp.order_inventory_detail_id;
        SELECT code INTO v_counter_code FROM counters WHERE id = v_cmp.counter_id;
        v_rep_order_num := fn_next_document_number('ORD', v_cmp.counter_id, v_counter_code);

        INSERT INTO orders (
            order_number, counter_id, requester_id, order_type, status,
            notes, parent_order_id, approved_by, approved_at
        ) VALUES (
            v_rep_order_num, v_cmp.counter_id, v_cmp.requested_by, 'REPLACEMENT', 'APPROVED',
            'Replacement Order otomatis dari Inventory Complaint ' || v_cmp.complaint_number,
            v_cmp.order_id, p_user_id, now()
        ) RETURNING id INTO v_rep_order_id;

        INSERT INTO order_inventory_details (
            order_id, inventory_item_id, requested_quantity, quantity
        ) VALUES (
            v_rep_order_id, v_inv.inventory_item_id, v_cmp.quantity_affected, v_cmp.quantity_affected
        );
    END IF;

    UPDATE inventory_complaints
    SET status = p_status,
        resolution_notes = p_notes,
        resolved_by = p_user_id,
        resolved_at = now(),
        replacement_order_id = v_rep_order_id
    WHERE id = p_complaint_id
    RETURNING * INTO v_cmp;

    RETURN to_jsonb(v_cmp);
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

-- =====================================================================
-- 16. VIEWS (security_invoker = on)
-- =====================================================================

CREATE OR REPLACE VIEW v_order_item_fulfillment WITH (security_invoker = on) AS
SELECT
    o.id AS order_id,
    o.order_number,
    o.counter_id,
    'FILM'::text AS item_category,
    (fp.brand || ' ' || fp.type_code)::text AS item_code,
    pp.position_name AS item_description,
    ofd.total_quantity AS ordered_quantity,
    COALESCE(orfd.quantity_received, 0) AS received_quantity,
    (ofd.total_quantity - COALESCE(orfd.quantity_received, 0)) AS outstanding_quantity,
    CASE
        WHEN COALESCE(orfd.quantity_received, 0) >= ofd.total_quantity THEN 'FULFILLED'
        WHEN COALESCE(orfd.quantity_received, 0) > 0 THEN 'PARTIALLY_FULFILLED'
        ELSE 'UNFULFILLED'
    END AS fulfillment_status
FROM orders o
JOIN order_film_requests ofr ON ofr.order_id = o.id
JOIN order_film_details ofd ON ofd.order_film_request_id = ofr.id
JOIN package_positions pp ON pp.id = ofd.package_position_id
JOIN film_products fp ON fp.id = ofd.film_product_id
LEFT JOIN order_receivings rec ON rec.order_id = o.id
LEFT JOIN order_receiving_film_details orfd ON orfd.order_receiving_id = rec.id AND orfd.order_film_detail_id = ofd.id

UNION ALL

SELECT
    o.id AS order_id,
    o.order_number,
    o.counter_id,
    'INVENTORY'::text AS item_category,
    ii.name AS item_code,
    (ii.name || ' (' || ii.unit || ')')::text AS item_description,
    oid.quantity AS ordered_quantity,
    COALESCE(orid.quantity_received, 0) AS received_quantity,
    (oid.quantity - COALESCE(orid.quantity_received, 0)) AS outstanding_quantity,
    CASE
        WHEN COALESCE(orid.quantity_received, 0) >= oid.quantity THEN 'FULFILLED'
        WHEN COALESCE(orid.quantity_received, 0) > 0 THEN 'PARTIALLY_FULFILLED'
        ELSE 'UNFULFILLED'
    END AS fulfillment_status
FROM orders o
JOIN order_inventory_details oid ON oid.order_id = o.id
JOIN inventory_items ii ON ii.id = oid.inventory_item_id
LEFT JOIN order_receivings rec ON rec.order_id = o.id
LEFT JOIN order_receiving_inventory_details orid ON orid.order_receiving_id = rec.id AND orid.order_inventory_detail_id = oid.id;

CREATE OR REPLACE VIEW v_box_history WITH (security_invoker = on) AS
SELECT
    cbm.id AS movement_id,
    cb.id AS container_box_id,
    cb.box_code,
    cbm.from_status,
    cbm.to_status,
    fc.name AS from_counter_name,
    tc.name AS to_counter_name,
    cbm.order_id,
    o.order_number,
    cbm.trip_id,
    dt.trip_date,
    cbm.material_return_id,
    mr.return_number,
    cbm.moved_by,
    u.full_name AS moved_by_name,
    cbm.notes,
    cbm.moved_at,
    cbm.from_counter_id,
    cbm.to_counter_id
FROM container_box_movements cbm
JOIN container_boxes cb ON cb.id = cbm.container_box_id
LEFT JOIN counters fc ON fc.id = cbm.from_counter_id
LEFT JOIN counters tc ON tc.id = cbm.to_counter_id
LEFT JOIN orders o ON o.id = cbm.order_id
LEFT JOIN delivery_trips dt ON dt.id = cbm.trip_id
LEFT JOIN material_returns mr ON mr.id = cbm.material_return_id
LEFT JOIN users u ON u.id = cbm.moved_by
ORDER BY cbm.moved_at DESC;

CREATE OR REPLACE VIEW v_box_usage_history WITH (security_invoker = on) AS
SELECT
    obu.id AS usage_id,
    cb.id AS container_box_id,
    cb.box_code,
    o.id AS order_id,
    o.order_number,
    c.id AS destination_counter_id,
    c.name AS destination_counter_name,
    pp.position_name,
    fp.brand AS film_brand,
    fp.type_code AS film_type_code,
    obc.quantity,
    obu.created_at AS packed_at
FROM order_box_usages obu
JOIN container_boxes cb ON cb.id = obu.container_box_id
JOIN orders o ON o.id = obu.order_id
JOIN counters c ON c.id = o.counter_id
JOIN order_box_contents obc ON obc.order_box_usage_id = obu.id
JOIN order_film_details ofd ON ofd.id = obc.order_film_detail_id
JOIN package_positions pp ON pp.id = ofd.package_position_id
JOIN film_products fp ON fp.id = ofd.film_product_id
ORDER BY obu.created_at DESC;

CREATE OR REPLACE VIEW v_box_return_usage_history WITH (security_invoker = on) AS
SELECT
    mrb.id AS return_box_id,
    cb.id AS container_box_id,
    cb.box_code,
    mr.id AS material_return_id,
    mr.return_number,
    c.id AS source_counter_id,
    c.name AS source_counter_name,
    pp.position_name,
    fp.brand AS film_brand,
    fp.type_code AS film_type_code,
    mrd.quantity,
    mrd.reason,
    mr.created_at AS returned_requested_at
FROM material_return_boxes mrb
JOIN container_boxes cb ON cb.id = mrb.container_box_id
JOIN material_returns mr ON mr.id = mrb.material_return_id
JOIN counters c ON c.id = mr.counter_id
JOIN material_return_details mrd ON mrd.material_return_id = mr.id
JOIN order_film_details ofd ON ofd.id = mrd.order_film_detail_id
JOIN package_positions pp ON pp.id = ofd.package_position_id
JOIN film_products fp ON fp.id = ofd.film_product_id
ORDER BY mr.created_at DESC;

-- =====================================================================
-- 17. ROW LEVEL SECURITY (Default-Deny; Backend mengakses via service_role)
-- =====================================================================

ALTER TABLE document_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE film_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE package_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE counter_inventory_stocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_film_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_film_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_inventory_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE container_boxes ENABLE ROW LEVEL SECURITY;
ALTER TABLE fleet_vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_box_usages ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_box_contents ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_box_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE container_box_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE trip_stops ENABLE ROW LEVEL SECURITY;
ALTER TABLE trip_stop_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE trip_stop_box_pickups ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_receivings ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_receiving_film_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_receiving_inventory_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE material_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE material_return_boxes ENABLE ROW LEVEL SECURITY;
ALTER TABLE material_return_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE trip_stop_material_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE device_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- =====================================================================
-- 18. HARDENED AUTH SIGNUP TRIGGER & FUNCTION SEARCH_PATH
-- =====================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.users (id, role_id, username, email, avatar_url, full_name, phone_number, is_active)
    VALUES (
        NEW.id,
        NULL,
        left(
            COALESCE(
                NULLIF(trim(NEW.raw_user_meta_data->>'username'), ''),
                split_part(NEW.email, '@', 1) || '_' || left(NEW.id::text, 8)
            ),
            50
        ),
        NEW.email,
        NEW.raw_user_meta_data->>'avatar_url',
        COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''), NEW.email),
        NULLIF(trim(COALESCE(NEW.raw_user_meta_data->>'phone_number', NEW.raw_user_meta_data->>'phone', '')), ''),
        FALSE
    )
    ON CONFLICT (id) DO NOTHING;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
    v_fn RECORD;
BEGIN
    FOR v_fn IN
        SELECT p.oid::regprocedure AS sig
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.prokind = 'f'
    LOOP
        EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp;', v_fn.sig);
    END LOOP;
END $$;
