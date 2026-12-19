-- =====================================================================
-- Incremental Migration: trip_stops status lifecycle alignment
--   PENDING -> ONGOING -> ARRIVED -> COMPLETED | CANCELLED
--
-- Decisions:
--   1. Start Trip (PLANNED -> ONGOING): ALL trip_stops transition
--      simultaneously from PENDING -> ONGOING (started_at set).
--   2. Cancel Trip (PLANNED -> CANCELLED): ALL uncompleted trip_stops
--      transition to CANCELLED (cancelled_at set).
--
-- IMPORTANT (PostgreSQL Enum Rule):
--   ALTER TYPE ... ADD VALUE must be committed before the new enum
--   values are referenced in a GENERATED ALWAYS AS expression.
--   If running in Supabase SQL Editor, run Step 1 FIRST, then Step 2.
-- =====================================================================

-- ---------------------------------------------------------------------
-- STEP 1: Add enum values & timestamp columns (run & commit first)
-- ---------------------------------------------------------------------
ALTER TYPE trip_stop_status ADD VALUE IF NOT EXISTS 'ONGOING' AFTER 'PENDING';
ALTER TYPE trip_stop_status ADD VALUE IF NOT EXISTS 'CANCELLED' AFTER 'COMPLETED';

ALTER TABLE trip_stops
    ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;

-- ---------------------------------------------------------------------
-- STEP 2: Backfill, rebuild generated status column & update triggers
-- ---------------------------------------------------------------------
-- Backfill existing rows safely
UPDATE trip_stops ts
SET started_at = COALESCE(ts.arrived_at, dt.updated_at, now())
FROM delivery_trips dt
WHERE dt.id = ts.trip_id
  AND ts.started_at IS NULL
  AND (dt.status IN ('ONGOING', 'COMPLETED') OR ts.arrived_at IS NOT NULL OR ts.completed_at IS NOT NULL);

UPDATE trip_stops ts
SET cancelled_at = COALESCE(dt.updated_at, now())
FROM delivery_trips dt
WHERE dt.id = ts.trip_id
  AND dt.status = 'CANCELLED'
  AND ts.cancelled_at IS NULL
  AND ts.completed_at IS NULL;

-- Rebuild generated column status with 5-state lifecycle
ALTER TABLE trip_stops DROP COLUMN IF EXISTS status;
ALTER TABLE trip_stops
    ADD COLUMN status trip_stop_status GENERATED ALWAYS AS (
        CASE
            WHEN cancelled_at IS NOT NULL THEN 'CANCELLED'::trip_stop_status
            WHEN completed_at IS NOT NULL THEN 'COMPLETED'::trip_stop_status
            WHEN arrived_at IS NOT NULL THEN 'ARRIVED'::trip_stop_status
            WHEN started_at IS NOT NULL THEN 'ONGOING'::trip_stop_status
            ELSE 'PENDING'::trip_stop_status
        END
    ) STORED;

-- Update sequential & state guard trigger on trip_stops
CREATE OR REPLACE FUNCTION trg_validate_stop_sequential_execution()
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
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

-- Update auto-complete trip trigger to ignore CANCELLED stops
CREATE OR REPLACE FUNCTION trg_auto_complete_delivery_trip()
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
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

-- Create trigger to sync all trip_stops PENDING -> ONGOING when trip starts
CREATE OR REPLACE FUNCTION trg_sync_trip_stops_on_trip_start()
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
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS sync_trip_stops_on_trip_start ON delivery_trips;
CREATE TRIGGER sync_trip_stops_on_trip_start
    AFTER UPDATE ON delivery_trips
    FOR EACH ROW EXECUTE FUNCTION trg_sync_trip_stops_on_trip_start();

-- Update cancel trip trigger to cascade CANCELLED to all uncompleted trip_stops
CREATE OR REPLACE FUNCTION trg_release_trip_stops_on_cancel()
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
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;
