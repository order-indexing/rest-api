-- =====================================================================
-- Incremental Migration (Non-Destructive):
--   1. Monthly document numbering per PDC in Asia/Jakarta (WIB)
--      Applies to ORD/, RET/, CMP/ via fn_next_document_number
--      Format: {DOC_TYPE}/{COUNTER_CODE}/{YYYYMM}/{0001}
--   2. Inventory edit window: PENDING, APPROVED, PROCESSING
--      (locked permanently on READY_TO_SHIP and beyond)
--   3. Move Warehouse stock deduction (ORDER_OUT) from fn_approve_order
--      (and fn_resolve_inventory_complaint replacement creation) to
--      fn_verify_order_packing (PROCESSING -> READY_TO_SHIP)
--   4. Add atomic RPC fn_update_order_inventory_items
--
-- Non-destructive: uses CREATE OR REPLACE FUNCTION / TRIGGER only
-- (no DROP TABLE / DROP COLUMN / DROP TRIGGER).
-- =====================================================================

-- 1. Monthly document sequence generator in WIB (Asia/Jakarta)
CREATE OR REPLACE FUNCTION fn_next_document_number(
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

-- 2. Allow order_inventory_details mutation during PENDING, APPROVED, PROCESSING
CREATE OR REPLACE FUNCTION trg_protect_order_inventory_details()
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

CREATE OR REPLACE TRIGGER protect_order_inventory_details_after_approval
    BEFORE INSERT OR UPDATE OR DELETE ON order_inventory_details
    FOR EACH ROW EXECUTE FUNCTION trg_protect_order_inventory_details();

-- 3. Remove Warehouse stock deduction from fn_approve_order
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

-- 4. Atomic RPC for updating inventory items during PENDING, APPROVED, or PROCESSING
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

-- 5. Deduct Warehouse stock atomically in fn_verify_order_packing (PROCESSING -> READY_TO_SHIP)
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

-- 6. Prevent double stock deduction for replacement orders created by inventory complaints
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
