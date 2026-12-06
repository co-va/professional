-- Professional owns warehouse storage. This is the clean target schema,
-- not an additive migration on the old Core inventory tables.
CREATE TABLE warehouse_item (
  tenant_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  code TEXT,
  receipt_unit TEXT NOT NULL CHECK (receipt_unit IN ('шт.', 'уп.')),
  accounting_unit TEXT NOT NULL CHECK (accounting_unit IN ('шт.', 'г', 'мл')),
  pieces_per_package INTEGER,
  measured_amount NUMERIC(14,3),
  tare_weight NUMERIC(14,3),
  can_consume BOOLEAN NOT NULL DEFAULT FALSE,
  can_sell BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (tenant_id, item_id),
  UNIQUE (tenant_id, code),
  CHECK (pieces_per_package IS NULL OR (receipt_unit = 'уп.' AND pieces_per_package > 0)),
  CHECK (measured_amount IS NULL OR (accounting_unit IN ('г', 'мл') AND measured_amount > 0)),
  CHECK (tare_weight IS NULL OR (accounting_unit = 'г' AND tare_weight > 0)),
  CHECK (tare_weight IS NULL OR measured_amount IS NULL OR tare_weight < measured_amount)
);

-- Identity pairs are a single record; never independent SKU/barcode lists.
CREATE TABLE warehouse_item_identifier (
  tenant_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  sku TEXT NOT NULL DEFAULT '',
  barcode TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (tenant_id, item_id, sku, barcode),
  FOREIGN KEY (tenant_id, item_id) REFERENCES warehouse_item (tenant_id, item_id),
  CHECK (length(trim(sku)) > 0 OR length(trim(barcode)) > 0)
);

-- Counterparty identity is stored once; history refers to its ID.
CREATE TABLE warehouse_counterparty (
  tenant_id TEXT NOT NULL,
  counterparty_id TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  PRIMARY KEY (tenant_id, counterparty_id)
);

-- Prices live exclusively here. A source event is recorded once.
-- receipt_unit records the basis of the historical purchase, not a card setting.
CREATE TABLE warehouse_purchase_history (
  tenant_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('created','supplier-linked','supplier-price-changed','price-list-imported','price-list-changed','purchase-confirmed')),
  source_id TEXT NOT NULL CHECK (length(trim(source_id)) > 0),
  effective_from DATE NOT NULL,
  recorded_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  purchase_price NUMERIC(14,4) NOT NULL CHECK (purchase_price >= 0),
  receipt_unit TEXT NOT NULL CHECK (receipt_unit IN ('шт.', 'уп.')),
  supplier_id TEXT,
  PRIMARY KEY (tenant_id, item_id, source_kind, source_id),
  FOREIGN KEY (tenant_id, item_id) REFERENCES warehouse_item (tenant_id, item_id),
  FOREIGN KEY (tenant_id, supplier_id) REFERENCES warehouse_counterparty (tenant_id, counterparty_id)
);
CREATE INDEX warehouse_purchase_history_date ON warehouse_purchase_history
  (tenant_id, item_id, effective_from DESC, recorded_at DESC);
