-- Professional owns these original dated purchase facts.
-- Execute only against the approved Professional warehouse database.
-- Never use current card price or unit-cost periods to fabricate this table.
BEGIN;
CREATE SCHEMA IF NOT EXISTS professional_warehouse;
CREATE TABLE IF NOT EXISTS professional_warehouse.purchase_price_history (
  tenant_id text NOT NULL CHECK (length(tenant_id) > 0),
  item_id text NOT NULL CHECK (length(item_id) > 0),
  event_type text NOT NULL CHECK (event_type IN
    ('created','supplier-linked','supplier-price-changed','price-list-imported','price-list-changed','purchase-confirmed')),
  source_id text NOT NULL CHECK (length(source_id) > 0),
  effective_from date NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  purchase_price numeric(14,4) NOT NULL CHECK (purchase_price >= 0),
  receipt_unit text NOT NULL CHECK (receipt_unit IN ('шт.','уп.')),
  supplier_id text,
  supplier_name text,
  PRIMARY KEY (tenant_id, item_id, event_type, source_id)
);
CREATE INDEX IF NOT EXISTS purchase_price_history_as_of_idx
 ON professional_warehouse.purchase_price_history
 (tenant_id,item_id,effective_from DESC,recorded_at DESC,event_type DESC,source_id DESC);
COMMIT;
